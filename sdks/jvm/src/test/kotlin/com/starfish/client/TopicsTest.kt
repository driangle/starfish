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
import kotlin.test.assertFailsWith

class TopicsTest {
    private suspend fun joinedClient(mock: MockWebSocketTransport): StarfishClient {
        val client = clientWith(mock)
        client.connect()
        client.join("room")
        return client
    }

    @Test
    fun `subscribe sends a topic subscribe request`() =
        runBlocking {
            val mock = MockWebSocketTransport(defaultResponder())
            val client = joinedClient(mock)
            client.subscribe("chat")
            val sub = mock.sentWith("topic", "subscribe")!!
            assertEquals("chat", sub.header.topic)
            assertEquals("room", sub.header.session)
            client.disconnect()
        }

    @Test
    fun `publish sends a topic publish frame with payload`() =
        runBlocking {
            val mock = MockWebSocketTransport(defaultResponder())
            val client = joinedClient(mock)
            client.publish("chat", buildJsonObject { put("text", "hi") })
            val pub = mock.sentWith("topic", "publish")!!
            assertEquals("chat", pub.header.topic)
            assertEquals(
                "hi",
                pub.payload
                    ?.get("text")
                    ?.jsonPrimitive
                    ?.content,
            )
            client.disconnect()
        }

    @Test
    fun `incoming topic message routes to the topic flow`() =
        runBlocking {
            val mock = MockWebSocketTransport(defaultResponder())
            val client = joinedClient(mock)
            client.subscribe("chat")

            val first = collectFirst(client.topic("chat"))
            mock.inject(
                event(
                    "topic",
                    "message",
                    from = "client_a",
                    session = "room",
                    topic = "chat",
                    payload = buildJsonObject { put("text", "yo") },
                ),
            )
            val frame = first.await()
            assertEquals("client_a", frame.header.from)
            assertEquals(
                "yo",
                frame.payload
                    ?.get("text")
                    ?.jsonPrimitive
                    ?.content,
            )
            client.disconnect()
        }

    @Test
    fun `publishing an over-long topic name fails locally`() =
        runBlocking {
            val mock = MockWebSocketTransport(defaultResponder())
            val client = joinedClient(mock)
            assertFailsWith<StarfishException> {
                client.publish("t".repeat(200), JsonPrimitive("x"))
            }
            client.disconnect()
        }
}
