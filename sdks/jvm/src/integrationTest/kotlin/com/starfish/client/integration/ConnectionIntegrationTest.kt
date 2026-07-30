package com.starfish.client.integration

import com.starfish.client.ConnectionState
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull

class ConnectionIntegrationTest {
    @Test
    fun `connects, handshakes, and assigns a client id`() =
        runBlocking {
            IntegrationSupport.requireServer()
            val client = IntegrationSupport.newClient()
            withTimeout(10_000) { client.connect() }

            assertEquals(ConnectionState.CONNECTED, client.connectionState.value)
            assertNotNull(client.clientId, "server should assign a client id")
            assertNotNull(client.namespace, "server should report a namespace")

            client.disconnect()
            assertEquals(ConnectionState.DISCONNECTED, client.connectionState.value)
        }
}
