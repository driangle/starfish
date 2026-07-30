package com.starfish.client.integration

import com.starfish.client.JoinOptions
import com.starfish.client.testing.collectFirst
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals

class MessagingIntegrationTest {
    @Test
    fun `direct send reaches the target`() =
        runBlocking {
            IntegrationSupport.requireServer()
            val (a, b) = joinedPair()

            val first = collectFirst(b.messages)
            a.send(b.clientId!!, buildJsonObject { put("text", "dm") })
            val dm = first.await(5000)

            assertEquals(a.clientId, dm.header.from)
            assertEquals(
                "dm",
                dm.payload
                    ?.get("text")
                    ?.jsonPrimitive
                    ?.content,
            )
            a.disconnect()
            b.disconnect()
        }

    @Test
    fun `broadcast reaches other clients in the session`() =
        runBlocking {
            IntegrationSupport.requireServer()
            val (a, b) = joinedPair()

            // Broadcast's delivered shape is not pinned by the spec, so match on the
            // payload via the raw event stream rather than assuming a resource/method.
            val first =
                collectFirst(
                    b.events().filter {
                        it.payload
                            ?.get("text")
                            ?.jsonPrimitive
                            ?.content == "all"
                    },
                )
            a.broadcast(buildJsonObject { put("text", "all") })
            val frame = first.await(5000)

            assertEquals(a.clientId, frame.header.from)
            a.disconnect()
            b.disconnect()
        }

    private suspend fun joinedPair(): Pair<com.starfish.client.StarfishClient, com.starfish.client.StarfishClient> {
        val room = IntegrationSupport.uniqueName("room")
        val a = IntegrationSupport.newClient()
        a.connect()
        a.join(room, JoinOptions(create = true))
        val b = IntegrationSupport.newClient()
        b.connect()
        b.join(room, JoinOptions(create = true))
        return a to b
    }
}
