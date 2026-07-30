package com.starfish.client

import com.starfish.client.testing.MockWebSocketTransport
import com.starfish.client.testing.clientWith
import com.starfish.client.testing.okResponse
import com.starfish.client.testing.welcomeFor
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class ClockTest {
    @Test
    fun `sync estimates an offset that tracks server time`() =
        runBlocking {
            val serverBase = 5_000_000_000L
            val mock =
                MockWebSocketTransport { req ->
                    when {
                        req.header.resource == "client" -> listOf(welcomeFor(req))
                        req.header.resource == "clock" -> listOf(okResponse(req, buildJsonObject { put("serverTime", serverBase) }))
                        else -> listOf(okResponse(req))
                    }
                }
            val client = clientWith(mock)
            client.connect()

            client.clock.sync(samples = 3)
            // now() should read close to the (constant) server clock we returned.
            assertTrue(abs(client.clock.now() - serverBase) < 2000, "now()=${client.clock.now()} not near $serverBase")
            client.disconnect()
        }

    @Test
    fun `sync fails when the server returns no time`() =
        runBlocking {
            val mock =
                MockWebSocketTransport { req ->
                    if (req.header.resource == "client") listOf(welcomeFor(req)) else listOf(okResponse(req))
                }
            val client = clientWith(mock)
            client.connect()
            val ex = assertFailsWith<StarfishException> { client.clock.sync(samples = 2) }
            assertEquals(ErrorCode.CLOCK_SYNC_FAILED.name, ex.code)
            client.disconnect()
        }
}
