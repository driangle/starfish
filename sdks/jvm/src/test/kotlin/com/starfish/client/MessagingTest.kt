package com.starfish.client

import com.starfish.client.testing.MockWebSocketTransport
import com.starfish.client.testing.clientWith
import com.starfish.client.testing.collectFirst
import com.starfish.client.testing.defaultResponder
import com.starfish.client.testing.event
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals

class MessagingTest {
    private suspend fun joinedClient(mock: MockWebSocketTransport): StarfishClient {
        val client = clientWith(mock)
        client.connect()
        client.join("room")
        return client
    }

    @Test
    fun `send targets a single client`() =
        runBlocking {
            val mock = MockWebSocketTransport(defaultResponder())
            val client = joinedClient(mock)
            client.send("client_b", JsonPrimitive("hello"))
            val sent = mock.sentWith("message", "send")!!
            assertEquals(FrameTarget.Single("client_b"), sent.header.to)
            assertEquals(
                "hello",
                sent.payload
                    ?.get("data")
                    ?.jsonPrimitive
                    ?.content,
            )
            client.disconnect()
        }

    @Test
    fun `send carries execAt from options onto the header`() =
        runBlocking {
            val mock = MockWebSocketTransport(defaultResponder())
            val client = joinedClient(mock)
            client.send("client_b", JsonPrimitive("cue"), HeaderOptions(execAt = 1_783_440_000_000L))
            assertEquals(1_783_440_000_000L, mock.sentWith("message", "send")!!.header.execAt)
            client.disconnect()
        }

    @Test
    fun `broadcast carries execAt from options onto the header`() =
        runBlocking {
            val mock = MockWebSocketTransport(defaultResponder())
            val client = joinedClient(mock)
            client.broadcast(buildJsonObject { put("cue", "start") }, HeaderOptions(execAt = 1_783_440_000_000L))
            assertEquals(1_783_440_000_000L, mock.sentWith("session", "broadcast")!!.header.execAt)
            client.disconnect()
        }

    @Test
    fun `broadcast goes to the session`() =
        runBlocking {
            val mock = MockWebSocketTransport(defaultResponder())
            val client = joinedClient(mock)
            client.broadcast(buildJsonObject { put("text", "all") })
            val sent = mock.sentWith("session", "broadcast")!!
            assertEquals("room", sent.header.session)
            client.disconnect()
        }

    @Test
    fun `incoming message message reaches the messages flow`() =
        runBlocking {
            val mock = MockWebSocketTransport(defaultResponder())
            val client = joinedClient(mock)
            val first = collectFirst(client.messages)
            mock.inject(event("message", "message", from = "client_a", payload = buildJsonObject { put("text", "hey") }))
            val frame = first.await()
            assertEquals("client_a", frame.header.from)
            client.disconnect()
        }
}
