package com.starfish.client

import com.starfish.client.testing.MockWebSocketTransport
import com.starfish.client.testing.clientWith
import com.starfish.client.testing.collectFirst
import com.starfish.client.testing.errorResponse
import com.starfish.client.testing.event
import com.starfish.client.testing.okResponse
import com.starfish.client.testing.welcomeFor
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class DataModuleTest {
    @Test
    fun `save serializes op and scope to their wire strings`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    when {
                        req.header.resource == "client" -> listOf(welcomeFor(req))
                        req.header.resource == "data" && req.header.method == "save" ->
                            listOf(
                                okResponse(
                                    req,
                                    buildJsonObject {
                                        put("key", "score")
                                        put("scope", "session")
                                        put("version", 1)
                                    },
                                ),
                            )
                        else -> listOf(okResponse(req))
                    }
                }
            val client = clientWith(mock)
            client.connect()
            client.join("room")

            val result =
                client.save(
                    SaveOptions(key = "score", scope = DataScope.SESSION, op = DataOp.COUNTER_ADD, data = JsonPrimitive(5)),
                )

            val saved = mock.sentWith("data", "save")!!
            assertEquals(
                "counter.add",
                saved.payload
                    ?.get("op")
                    ?.jsonPrimitive
                    ?.content,
            )
            assertEquals(
                "session",
                saved.payload
                    ?.get("scope")
                    ?.jsonPrimitive
                    ?.content,
            )
            assertEquals(1, result.version)
            assertEquals("score", result.key)
            client.disconnect()
        }

    @Test
    fun `optimistic-concurrency conflict surfaces as a retryable error`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    when {
                        req.header.resource == "client" -> listOf(welcomeFor(req))
                        req.header.resource == "data" -> listOf(errorResponse(req, "data.conflict", "version mismatch", retry = true))
                        else -> listOf(okResponse(req))
                    }
                }
            val client = clientWith(mock)
            client.connect()
            client.join("room")

            val ex =
                assertFailsWith<StarfishException> {
                    client.save(
                        SaveOptions(
                            key = "score",
                            scope = DataScope.SESSION,
                            op = DataOp.REPLACE,
                            data = JsonPrimitive(1),
                            expectedVersion = 2,
                        ),
                    )
                }
            assertEquals("data.conflict", ex.code)
            assertEquals(true, ex.retry)
            client.disconnect()
        }

    @Test
    fun `data changed events reach the key flow`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    if (req.header.resource == "client") listOf(welcomeFor(req)) else listOf(okResponse(req))
                }
            val client = clientWith(mock)
            client.connect()

            val first = collectFirst(client.key("score"))
            mock.inject(
                event(
                    "data",
                    "changed",
                    payload =
                        buildJsonObject {
                            put("key", "score")
                            put("scope", "session")
                            put("version", 4)
                            put("data", 7)
                        },
                ),
            )
            val change = first.await()
            assertEquals(4, change.version)
            assertEquals("score", change.key)
            client.disconnect()
        }

    @Test
    fun `subscribe sends spec envelope and filters exact keys`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    if (req.header.resource == "client") listOf(welcomeFor(req)) else listOf(okResponse(req))
                }
            val client = clientWith(mock)
            client.connect()
            client.join("room")

            client.dataSubscribe(DataSubscribeOptions(keys = listOf("score")))
            val subscribed = mock.sentWith("data", "subscribe")!!
            assertEquals("room", subscribed.header.session)
            assertEquals(
                "session",
                subscribed.payload
                    ?.get("scope")
                    ?.jsonPrimitive
                    ?.content,
            )
            assertEquals(
                "score",
                subscribed.payload
                    ?.get("keys")
                    ?.jsonArray
                    ?.single()
                    ?.jsonPrimitive
                    ?.content,
            )
            assertNull(subscribed.payload?.get("prefixes"))

            val first = collectFirst(client.dataChanges)
            mock.inject(dataChanged("other"))
            mock.inject(dataChanged("score"))
            assertEquals("score", first.await().key)
            client.disconnect()
        }

    @Test
    fun `prefix subscription and unsubscribe update event filtering`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    if (req.header.resource == "client") listOf(welcomeFor(req)) else listOf(okResponse(req))
                }
            val client = clientWith(mock)
            client.connect()
            client.join("room")
            client.dataSubscribe(DataSubscribeOptions(keys = listOf("score"), prefixes = listOf("sketch/")))

            client.dataUnsubscribe(DataSubscribeOptions(keys = listOf("score")))
            val prefixFirst = collectFirst(client.dataChanges)
            mock.inject(dataChanged("score"))
            mock.inject(dataChanged("sketch/line-1"))
            assertEquals("sketch/line-1", prefixFirst.await().key)

            client.dataUnsubscribe()
            val firehoseFirst = collectFirst(client.dataChanges)
            mock.inject(dataChanged("unrelated"))
            assertEquals("unrelated", firehoseFirst.await().key)
            client.disconnect()
        }

    @Test
    fun `subscriptions are replayed after reconnect`() =
        runBlocking {
            val first =
                MockWebSocketTransport { req ->
                    if (req.header.resource == "client") listOf(welcomeFor(req)) else listOf(okResponse(req))
                }
            val second =
                MockWebSocketTransport { req ->
                    if (req.header.resource == "client") listOf(welcomeFor(req, resumed = true)) else listOf(okResponse(req))
                }
            var connectionCount = 0
            val client =
                StarfishClient(
                    StarfishClientOptions(
                        server = "ws://mock/starfish",
                        reconnect = ReconnectOptions(baseDelayMs = 1, maxDelayMs = 1),
                        webSocketFactory = { if (connectionCount++ == 0) first else second },
                    ),
                )
            client.connect()
            client.join("room")
            client.dataSubscribe(DataSubscribeOptions(keys = listOf("score"), prefixes = listOf("sketch/")))

            first.close(1006, "lost")
            withTimeout(2_000) {
                while (second.sentWith("data", "subscribe") == null) delay(10)
            }

            val replay = second.sentWith("data", "subscribe")!!
            assertEquals(
                "score",
                replay.payload
                    ?.get("keys")
                    ?.jsonArray
                    ?.single()
                    ?.jsonPrimitive
                    ?.content,
            )
            assertEquals(
                "sketch/",
                replay.payload
                    ?.get("prefixes")
                    ?.jsonArray
                    ?.single()
                    ?.jsonPrimitive
                    ?.content,
            )
            client.disconnect()
        }

    private fun dataChanged(key: String) =
        event(
            "data",
            "changed",
            payload =
                buildJsonObject {
                    put("key", key)
                    put("scope", "session")
                    put("version", 1)
                },
        )
}
