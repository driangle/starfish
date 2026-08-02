package com.starfish.client

import com.starfish.client.testing.MockWebSocketTransport
import com.starfish.client.testing.awaitValue
import com.starfish.client.testing.clientWith
import com.starfish.client.testing.event
import com.starfish.client.testing.okResponse
import com.starfish.client.testing.welcomeFor
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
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
