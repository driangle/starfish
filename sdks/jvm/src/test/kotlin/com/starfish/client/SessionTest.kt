package com.starfish.client

import com.starfish.client.testing.MockWebSocketTransport
import com.starfish.client.testing.awaitValue
import com.starfish.client.testing.clientWith
import com.starfish.client.testing.event
import com.starfish.client.testing.okResponse
import com.starfish.client.testing.welcomeFor
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SessionTest {
    private fun clientObj(
        id: String,
        name: String,
    ): JsonObject =
        buildJsonObject {
            put("id", id)
            put("name", name)
        }

    private fun rosterMock() =
        MockWebSocketTransport { req ->
            when {
                req.header.resource == "client" && req.header.method == "hello" ->
                    listOf(welcomeFor(req, clientId = "client_self"))
                req.header.resource == "session" && req.header.method == "join" ->
                    listOf(
                        okResponse(
                            req,
                            buildJsonObject {
                                put(
                                    "clients",
                                    buildJsonArray {
                                        add(clientObj("client_self", "Me"))
                                        add(clientObj("client_b", "Bob"))
                                    },
                                )
                            },
                        ),
                    )
                else -> listOf(okResponse(req))
            }
        }

    @Test
    fun `join populates the roster and peers excludes self`() =
        runBlocking {
            val mock = rosterMock()
            val client = clientWith(mock)
            client.connect()

            client.join("room")

            assertEquals(2, client.clients.value.size)
            assertEquals(listOf("client_b"), client.peers.value.map { it.id })
            assertEquals("room", mock.sentWith("session", "join")!!.header.session)
            client.disconnect()
        }

    @Test
    fun `join omits create when unset`() =
        runBlocking {
            // A bare join omits create (spec §6.2): the server treats a missing
            // create as false, so join is join-only unless the caller opts in.
            val mock = rosterMock()
            val client = clientWith(mock)
            client.connect()

            client.join("room")

            assertFalse(mock.sentWith("session", "join")!!.payload!!.containsKey("create"))
            client.disconnect()
        }

    @Test
    fun `join sends create when set`() =
        runBlocking {
            val mock = rosterMock()
            val client = clientWith(mock)
            client.connect()

            client.join("room", JoinOptions(create = true))

            assertTrue(mock.sentWith("session", "join")!!.payload!!.containsKey("create"))
            client.disconnect()
        }

    @Test
    fun `join includes the snapshot request when set`() =
        runBlocking {
            val mock = rosterMock()
            val client = clientWith(mock)
            client.connect()

            client.join("room", JoinOptions(snapshot = SnapshotOptions(SnapshotStateMode.VALUES)))

            val snapshot = mock.sentWith("session", "join")!!.payload!!["snapshot"] as JsonObject
            assertEquals("values", (snapshot["state"] as JsonPrimitive).content)
            client.disconnect()
        }

    @Test
    fun `join omits snapshot when unset`() =
        runBlocking {
            val mock = rosterMock()
            val client = clientWith(mock)
            client.connect()

            client.join("room")

            assertFalse(mock.sentWith("session", "join")!!.payload!!.containsKey("snapshot"))
            client.disconnect()
        }

    @Test
    fun `join surfaces peer presence on the client list`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    when {
                        req.header.resource == "client" && req.header.method == "hello" ->
                            listOf(welcomeFor(req, clientId = "client_self"))
                        req.header.resource == "session" && req.header.method == "join" ->
                            listOf(
                                okResponse(
                                    req,
                                    buildJsonObject {
                                        put(
                                            "clients",
                                            buildJsonArray {
                                                add(clientObj("client_self", "Me"))
                                                add(
                                                    buildJsonObject {
                                                        put("id", "camera")
                                                        put("role", "sensor")
                                                        put("presence", buildJsonObject { put("x", 0.4) })
                                                    },
                                                )
                                            },
                                        )
                                    },
                                ),
                            )
                        else -> listOf(okResponse(req))
                    }
                }
            val client = clientWith(mock)
            client.connect()
            client.join("room")

            val camera = client.clients.value.first { it.id == "camera" }
            assertEquals(0.4, (camera.presence!!["x"] as JsonPrimitive).content.toDouble())
            client.disconnect()
        }

    @Test
    fun `join response exposes the typed state snapshot`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    when {
                        req.header.resource == "client" && req.header.method == "hello" ->
                            listOf(welcomeFor(req, clientId = "client_self"))
                        req.header.resource == "session" && req.header.method == "join" ->
                            listOf(
                                okResponse(
                                    req,
                                    buildJsonObject {
                                        put("clients", buildJsonArray {})
                                        put(
                                            "snapshot",
                                            buildJsonObject {
                                                put(
                                                    "state",
                                                    buildJsonArray {
                                                        add(
                                                            buildJsonObject {
                                                                put("key", "score")
                                                                put("version", 3)
                                                                put("value", buildJsonObject { put("home", 1) })
                                                            },
                                                        )
                                                        add(
                                                            buildJsonObject {
                                                                put("key", "scene")
                                                                put("version", 1)
                                                            },
                                                        )
                                                    },
                                                )
                                            },
                                        )
                                    },
                                ),
                            )
                        else -> listOf(okResponse(req))
                    }
                }
            val client = clientWith(mock)
            client.connect()

            val snapshot = client.join("room").joinSnapshot!!
            assertEquals(2, snapshot.state.size)
            assertEquals("score", snapshot.state[0].key)
            assertEquals(3, snapshot.state[0].version)
            // A manifest-style entry (no value) leaves value null for explicit fetch.
            assertNull(snapshot.state[1].value)
            client.disconnect()
        }

    @Test
    fun `connected and disconnected events update the roster`() =
        runBlocking {
            val mock = rosterMock()
            val client = clientWith(mock)
            client.connect()
            client.join("room")

            mock.inject(
                event(
                    "session",
                    "connected",
                    session = "room",
                    payload = buildJsonObject { put("client", clientObj("client_c", "Carol")) },
                ),
            )
            awaitValue(client.clients) { it.size == 3 }

            mock.inject(event("session", "disconnected", session = "room", payload = buildJsonObject { put("clientId", "client_c") }))
            awaitValue(client.clients) { it.size == 2 }
            client.disconnect()
        }
}
