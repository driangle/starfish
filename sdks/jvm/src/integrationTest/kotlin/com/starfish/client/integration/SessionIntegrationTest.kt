package com.starfish.client.integration

import com.starfish.client.JoinOptions
import com.starfish.client.testing.awaitValue
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertTrue

class SessionIntegrationTest {
    @Test
    fun `two clients in a session see each other`() =
        runBlocking {
            IntegrationSupport.requireServer()
            val room = IntegrationSupport.uniqueName("room")

            val a = IntegrationSupport.newClient()
            a.connect()
            a.join(room, JoinOptions(create = true))

            val b = IntegrationSupport.newClient()
            b.connect()
            b.join(room, JoinOptions(create = true))

            // B learns about A from its own join response.
            assertTrue(b.peers.value.any { it.id == a.clientId }, "B should see A")
            // A learns about B via a connected event.
            awaitValue(a.peers, timeoutMs = 5000) { peers -> peers.any { it.id == b.clientId } }

            a.disconnect()
            b.disconnect()
        }
}
