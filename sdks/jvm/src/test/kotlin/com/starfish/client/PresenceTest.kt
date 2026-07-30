package com.starfish.client

import com.starfish.client.testing.MockWebSocketTransport
import com.starfish.client.testing.awaitValue
import com.starfish.client.testing.clientWith
import com.starfish.client.testing.defaultResponder
import com.starfish.client.testing.event
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class PresenceTest {
    private suspend fun joinedClient(mock: MockWebSocketTransport): StarfishClient {
        val client = clientWith(mock)
        client.connect()
        client.join("room")
        return client
    }

    @Test
    fun `set sends a full presence object`() =
        runBlocking {
            val mock = MockWebSocketTransport(defaultResponder())
            val client = joinedClient(mock)
            client.presenceSet(buildJsonObject { put("status", "online") })
            val set = mock.sentWith("presence", "set")!!
            assertEquals("room", set.header.session)
            assertEquals(
                "online",
                set.payload
                    ?.get("status")
                    ?.jsonPrimitive
                    ?.content,
            )
            client.disconnect()
        }

    @Test
    fun `oversized presence is rejected locally`() =
        runBlocking {
            val mock = MockWebSocketTransport(defaultResponder())
            val client = joinedClient(mock)
            val big = buildJsonObject { put("blob", "x".repeat(Limits.MAX_PRESENCE_SIZE + 1)) }
            assertFailsWith<StarfishException> { client.presenceSet(big) }
            client.disconnect()
        }

    @Test
    fun `presence updated events populate the map keyed by sender`() =
        runBlocking {
            val mock = MockWebSocketTransport(defaultResponder())
            val client = joinedClient(mock)
            mock.inject(event("presence", "updated", from = "client_b", payload = buildJsonObject { put("color", "red") }))
            val map = awaitValue(client.presenceStream) { it.containsKey("client_b") }
            assertEquals("red", map["client_b"]?.get("color")?.jsonPrimitive?.content)
            client.disconnect()
        }
}
