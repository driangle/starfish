package com.starfish.client.integration

import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertTrue

class ClockIntegrationTest {
    @Test
    fun `sync estimates a server-time offset`() =
        runBlocking {
            IntegrationSupport.requireServer()
            val client = IntegrationSupport.newClient()
            client.connect()

            client.clock.sync(samples = 3)
            // now() should be a plausible epoch-ms timestamp once synced.
            assertTrue(client.clock.now() > 1_000_000_000_000L, "now()=${client.clock.now()} not a plausible epoch time")
            client.disconnect()
        }
}
