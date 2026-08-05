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

class StateModuleTest {
    @Test
    fun `set serializes op and scope to their wire strings`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    when {
                        req.header.resource == "client" -> listOf(welcomeFor(req))
                        req.header.resource == "state" && req.header.method == "set" ->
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
                client.state.set(
                    SetOptions(key = "score", scope = StateScope.SESSION, op = StateOp.COUNTER_ADD, value = JsonPrimitive(5)),
                )

            val saved = mock.sentWith("state", "set")!!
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
                        req.header.resource == "state" -> listOf(errorResponse(req, "state.conflict", "version mismatch", retry = true))
                        else -> listOf(okResponse(req))
                    }
                }
            val client = clientWith(mock)
            client.connect()
            client.join("room")

            val ex =
                assertFailsWith<StarfishException> {
                    client.state.set(
                        SetOptions(
                            key = "score",
                            scope = StateScope.SESSION,
                            op = StateOp.REPLACE,
                            value = JsonPrimitive(1),
                            expectedVersion = 2,
                        ),
                    )
                }
            assertEquals("state.conflict", ex.code)
            assertEquals(true, ex.retry)
            client.disconnect()
        }

    @Test
    fun `state changed events reach the key flow`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    if (req.header.resource == "client") listOf(welcomeFor(req)) else listOf(okResponse(req))
                }
            val client = clientWith(mock)
            client.connect()

            val first = collectFirst(client.state.flow("score"))
            mock.inject(
                event(
                    "state",
                    "changed",
                    payload =
                        buildJsonObject {
                            put("key", "score")
                            put("scope", "session")
                            put("version", 4)
                            put("value", 7)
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

            client.state.subscribe(StateSubscribeOptions(keys = listOf("score")))
            val subscribed = mock.sentWith("state", "subscribe")!!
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

            val first = collectFirst(client.state.changes.flow)
            mock.inject(stateChanged("other"))
            mock.inject(stateChanged("score"))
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
            client.state.subscribe(StateSubscribeOptions(keys = listOf("score"), prefixes = listOf("sketch/")))

            client.state.unsubscribe(StateSubscribeOptions(keys = listOf("score")))
            val prefixFirst = collectFirst(client.state.changes.flow)
            mock.inject(stateChanged("score"))
            mock.inject(stateChanged("sketch/line-1"))
            assertEquals("sketch/line-1", prefixFirst.await().key)

            client.state.unsubscribe()
            val firehoseFirst = collectFirst(client.state.changes.flow)
            mock.inject(stateChanged("unrelated"))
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
            client.state.subscribe(StateSubscribeOptions(keys = listOf("score"), prefixes = listOf("sketch/")))

            first.close(1006, "lost")
            withTimeout(2_000) {
                while (second.sentWith("state", "subscribe") == null) delay(10)
            }

            val replay = second.sentWith("state", "subscribe")!!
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

    private fun stateChanged(key: String) =
        event(
            "state",
            "changed",
            payload =
                buildJsonObject {
                    put("key", key)
                    put("scope", "session")
                    put("version", 1)
                },
        )
}
