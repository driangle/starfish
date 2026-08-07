package com.starfish.client

import com.starfish.client.testing.MockWebSocketTransport
import com.starfish.client.testing.clientWith
import com.starfish.client.testing.collectFirst
import com.starfish.client.testing.errorResponse
import com.starfish.client.testing.event
import com.starfish.client.testing.okResponse
import com.starfish.client.testing.welcomeFor
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PoolTest {
    private fun member(
        id: String,
        name: String,
    ): JsonObject =
        buildJsonObject {
            put("id", id)
            put("name", name)
            put("attributes", buildJsonObject { put("skill", "pro") })
        }

    private fun enterOk(
        request: StarfishFrame,
        pool: String,
        members: List<JsonObject> = emptyList(),
    ): StarfishFrame =
        okResponse(
            request,
            buildJsonObject {
                put("pool", pool)
                put("members", buildJsonArray { members.forEach { add(it) } })
            },
        )

    @Test
    fun `policy enter uses the default policy and resolves the pool from the response`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    when {
                        req.header.method == "hello" -> listOf(welcomeFor(req))
                        req.header.resource == "pool" && req.header.method == "enter" ->
                            listOf(enterOk(req, pool = "lobby"))
                        else -> listOf(okResponse(req))
                    }
                }
            val client = clientWith(mock)
            client.connect()

            val result = client.pool.enter()

            assertEquals("lobby", result.pool)
            val sent = mock.sentWith("pool", "enter")!!
            // A default-policy entry carries no policy name; the pool owns the config.
            assertNull(sent.payload!!["policy"])
            client.disconnect()
        }

    @Test
    fun `ad-hoc enter sends the pool name, group size and attributes`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    when {
                        req.header.method == "hello" -> listOf(welcomeFor(req))
                        req.header.resource == "pool" && req.header.method == "enter" ->
                            listOf(enterOk(req, pool = "games", members = listOf(member("m1", "Ann"))))
                        else -> listOf(okResponse(req))
                    }
                }
            val client = clientWith(mock)
            client.connect()

            val result =
                client.pool.enter(
                    "games",
                    PoolEnterOptions(groupSize = 2, meta = buildJsonObject { put("region", "eu") }),
                )

            assertEquals("games", result.pool)
            assertEquals(listOf("m1"), result.members.map { it.id })
            // The pool plane names participant metadata `attributes` on the wire.
            assertEquals(
                "pro",
                result.members
                    .first()
                    .meta!!["skill"]!!
                    .jsonPrimitive.content,
            )
            val payload = mock.sentWith("pool", "enter")!!.payload!!
            assertEquals("games", payload["pool"]!!.jsonPrimitive.content)
            assertEquals(2, payload["groupSize"]!!.jsonPrimitive.content.toInt())
            assertTrue(payload.containsKey("attributes"))
            client.disconnect()
        }

    @Test
    fun `enter surfaces a policy error code from the server`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    when {
                        req.header.method == "hello" -> listOf(welcomeFor(req))
                        req.header.resource == "pool" && req.header.method == "enter" ->
                            listOf(errorResponse(req, ServerErrorCode.POOL_POLICY_NOT_FOUND, "No such policy."))
                        else -> listOf(okResponse(req))
                    }
                }
            val client = clientWith(mock)
            client.connect()

            val error =
                assertFailsWith<StarfishException> {
                    client.pool.enter(PoolPolicyEnterOptions(policy = "missing"))
                }
            assertEquals(ServerErrorCode.POOL_POLICY_NOT_FOUND, error.code)
            client.disconnect()
        }

    @Test
    fun `matched event emits with the minted session and clears the roster`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    when {
                        req.header.method == "hello" -> listOf(welcomeFor(req, clientId = "client_self"))
                        req.header.resource == "pool" && req.header.method == "enter" ->
                            listOf(enterOk(req, pool = "duos", members = listOf(member("m1", "Ann"))))
                        else -> listOf(okResponse(req))
                    }
                }
            val client = clientWith(mock)
            client.connect()
            client.pool.enter(PoolPolicyEnterOptions(policy = "duos"))
            assertEquals(
                listOf("m1"),
                client.pool.members.value
                    .map { it.id },
            )

            val matched = collectFirst(client.pool.matched)
            mock.inject(
                event(
                    resource = "pool",
                    method = "matched",
                    payload =
                        buildJsonObject {
                            put("pool", "duos")
                            put("session", "s-42")
                            put("peers", buildJsonArray { add(member("m1", "Ann")) })
                        },
                ),
            )

            val evt = matched.await()
            assertEquals("s-42", evt.session)
            assertEquals(listOf("m1"), evt.peers.map { it.id })
            // A match ends pool membership; the roster is cleared.
            assertTrue(
                client.pool.members.value
                    .isEmpty(),
            )
            client.disconnect()
        }

    @Test
    fun `joinProject connects, enters the policy and joins the matched session`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    when {
                        req.header.method == "hello" -> listOf(welcomeFor(req, clientId = "client_self"))
                        req.header.resource == "pool" && req.header.method == "enter" ->
                            listOf(
                                enterOk(req, pool = "duos"),
                                event(
                                    resource = "pool",
                                    method = "matched",
                                    payload =
                                        buildJsonObject {
                                            put("pool", "duos")
                                            put("session", "s-7")
                                            put("peers", buildJsonArray { add(member("peer", "Bob")) })
                                        },
                                ),
                            )
                        req.header.resource == "session" && req.header.method == "join" ->
                            listOf(
                                okResponse(
                                    req,
                                    buildJsonObject {
                                        put("clients", buildJsonArray { add(member("client_self", "Me")) })
                                    },
                                ),
                            )
                        else -> listOf(okResponse(req))
                    }
                }
            val client = clientWith(mock)

            val response = client.joinProject("proj", JoinProjectOptions(policy = "duos"))

            assertEquals("ok", response.payload!!["status"]!!.jsonPrimitive.content)
            // Declared the project at the handshake, entered the policy, then joined.
            assertEquals(
                "proj",
                mock
                    .sentWith("client", "hello")!!
                    .payload!!["project"]!!
                    .jsonPrimitive.content,
            )
            assertEquals(
                "duos",
                mock
                    .sentWith("pool", "enter")!!
                    .payload!!["policy"]!!
                    .jsonPrimitive.content,
            )
            assertEquals("s-7", mock.sentWith("session", "join")!!.header.session)
            client.disconnect()
        }
}
