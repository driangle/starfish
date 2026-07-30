package com.starfish.client.integration

import com.starfish.client.JoinOptions
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertTrue

class MultiClientIntegrationTest {
    @Test
    fun `namespaces isolate sessions with the same name`() =
        runBlocking {
            IntegrationSupport.requireServer()
            val room = IntegrationSupport.uniqueName("room")

            val a = IntegrationSupport.newClient(namespace = IntegrationSupport.uniqueName("ns"))
            a.connect()
            a.join(room, JoinOptions(create = true))

            val b = IntegrationSupport.newClient(namespace = IntegrationSupport.uniqueName("ns"))
            b.connect()
            b.join(room, JoinOptions(create = true))

            // Different namespaces => same room name is two distinct rooms.
            delay(500)
            assertTrue(a.peers.value.none { it.id == b.clientId }, "clients in different namespaces must not see each other")

            a.disconnect()
            b.disconnect()
        }
}
