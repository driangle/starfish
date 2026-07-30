package com.starfish.client

import com.starfish.client.testing.MockWebSocketTransport
import com.starfish.client.testing.clientWith
import com.starfish.client.testing.collectFirst
import com.starfish.client.testing.errorResponse
import com.starfish.client.testing.event
import com.starfish.client.testing.okResponse
import com.starfish.client.testing.welcomeFor
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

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
}
