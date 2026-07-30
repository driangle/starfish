package com.starfish.client.integration

import com.starfish.client.JoinOptions
import com.starfish.client.testing.awaitValue
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals

class PresenceIntegrationTest {
    @Test
    fun `presence set is delivered to peers`() =
        runBlocking {
            IntegrationSupport.requireServer()
            val room = IntegrationSupport.uniqueName("room")

            val a = IntegrationSupport.newClient()
            a.connect()
            a.join(room, JoinOptions(create = true))

            val b = IntegrationSupport.newClient()
            b.connect()
            b.join(room, JoinOptions(create = true))

            a.presenceSet(buildJsonObject { put("color", "red") })

            val map = awaitValue(b.presenceStream, timeoutMs = 5000) { it.containsKey(a.clientId) }
            assertEquals("red", map[a.clientId]?.get("color")?.jsonPrimitive?.content)

            a.disconnect()
            b.disconnect()
        }
}
