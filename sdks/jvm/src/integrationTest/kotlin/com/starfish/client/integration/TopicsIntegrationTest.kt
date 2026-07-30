package com.starfish.client.integration

import com.starfish.client.FrameKind
import com.starfish.client.JoinOptions
import com.starfish.client.testing.collectFirst
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals

class TopicsIntegrationTest {
    @Test
    fun `publish is delivered to a subscriber with server-added from and rewritten method`() =
        runBlocking {
            IntegrationSupport.requireServer()
            val room = IntegrationSupport.uniqueName("room")
            val topic = "chat"

            val publisher = IntegrationSupport.newClient()
            publisher.connect()
            publisher.join(room, JoinOptions(create = true))

            val subscriber = IntegrationSupport.newClient()
            subscriber.connect()
            subscriber.join(room, JoinOptions(create = true))
            subscriber.subscribe(topic)

            val first = collectFirst(subscriber.topic(topic))
            publisher.publish(topic, buildJsonObject { put("text", "hi") })
            val frame = first.await(5000)

            assertEquals(publisher.clientId, frame.header.from, "server should stamp `from`")
            assertEquals(FrameKind.EVENT, frame.header.kind)
            assertEquals("message", frame.header.method, "publish should be rewritten to message")
            assertEquals(
                "hi",
                frame.payload
                    ?.get("text")
                    ?.jsonPrimitive
                    ?.content,
            )

            publisher.disconnect()
            subscriber.disconnect()
        }
}
