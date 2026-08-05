package com.starfish.client.integration

import com.starfish.client.JoinOptions
import com.starfish.client.SetOptions
import com.starfish.client.StarfishException
import com.starfish.client.StateOp
import com.starfish.client.StateScope
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class StateIntegrationTest {
    @Test
    fun `set then get returns the stored value and version`() =
        runBlocking {
            IntegrationSupport.requireServer()
            val client = joinedClient()
            val key = IntegrationSupport.uniqueName("k")

            val saved = client.state.set(SetOptions(key, StateScope.SESSION, StateOp.REPLACE, JsonPrimitive(42)))
            assertTrue(saved.version >= 1)

            val got = client.state.get(key, StateScope.SESSION)
            assertEquals(saved.version, got.version)
            assertEquals("42", got.value?.jsonPrimitive?.content)
            client.disconnect()
        }

    @Test
    fun `counter add increments the stored version`() =
        runBlocking {
            IntegrationSupport.requireServer()
            val client = joinedClient()
            val key = IntegrationSupport.uniqueName("counter")

            val first = client.state.set(SetOptions(key, StateScope.SESSION, StateOp.COUNTER_ADD, JsonPrimitive(5)))
            val second = client.state.set(SetOptions(key, StateScope.SESSION, StateOp.COUNTER_ADD, JsonPrimitive(3)))
            assertTrue(second.version > first.version)
            client.disconnect()
        }

    @Test
    fun `stale expectedVersion is rejected as a conflict`() =
        runBlocking {
            IntegrationSupport.requireServer()
            val client = joinedClient()
            val key = IntegrationSupport.uniqueName("k")
            client.state.set(SetOptions(key, StateScope.SESSION, StateOp.REPLACE, JsonPrimitive(1)))

            val ex =
                assertFailsWith<StarfishException> {
                    client.state.set(SetOptions(key, StateScope.SESSION, StateOp.REPLACE, JsonPrimitive(2), expectedVersion = 999))
                }
            assertEquals("state.conflict", ex.code)
            client.disconnect()
        }

    private suspend fun joinedClient(): com.starfish.client.StarfishClient {
        val client = IntegrationSupport.newClient()
        client.connect()
        client.join(IntegrationSupport.uniqueName("room"), JoinOptions(create = true))
        return client
    }
}
