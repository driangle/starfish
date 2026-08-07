package com.starfish.client.integration

import com.starfish.client.JoinOptions
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertTrue

class MultiClientIntegrationTest {
    @Test
    fun `projects isolate sessions with the same name`() =
        runBlocking {
            IntegrationSupport.requireServer()
            val room = IntegrationSupport.uniqueName("room")

            val a = IntegrationSupport.newClient(project = IntegrationSupport.uniqueName("proj"))
            a.connect()
            a.join(room, JoinOptions(create = true))

            val b = IntegrationSupport.newClient(project = IntegrationSupport.uniqueName("proj"))
            b.connect()
            b.join(room, JoinOptions(create = true))

            // Different Projects => same room name is two distinct rooms.
            delay(500)
            assertTrue(a.peers.value.none { it.id == b.clientId }, "clients in different Projects must not see each other")

            a.disconnect()
            b.disconnect()
        }
}
