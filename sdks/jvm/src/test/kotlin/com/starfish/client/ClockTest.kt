package com.starfish.client

import com.starfish.client.testing.MockWebSocketTransport
import com.starfish.client.testing.clientWith
import com.starfish.client.testing.okResponse
import com.starfish.client.testing.welcomeFor
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ClockTest {
    private fun makeClock(now: AtomicLong = AtomicLong(System.currentTimeMillis())): Clock {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        val options = StarfishClientOptions(server = "ws://mock/starfish", webSocketFactory = { MockWebSocketTransport() })
        return Clock(Connection(options, scope), scope, now::get)
    }

    @Test
    fun `a fresh clock is unsynced with infinite error`() {
        val clock = makeClock()
        assertEquals(0, clock.offset)
        assertEquals(Double.POSITIVE_INFINITY, clock.error)
        assertFalse(clock.synced)
    }

    @Test
    fun `the minimum-RTT sample sets the offset and error`() {
        val time = AtomicLong(1_000)
        val clock = makeClock(time)
        clock.apply(
            listOf(
                Clock.Sample(offset = 100.0, rtt = 40.0, localTime = 900.0),
                Clock.Sample(offset = 25.0, rtt = 10.0, localTime = 900.0),
                Clock.Sample(offset = -500.0, rtt = 80.0, localTime = 900.0),
            ),
        )
        assertEquals(25, clock.offset)
        assertEquals(5.0, clock.error, 0.001)
        assertTrue(clock.synced)
        assertEquals(1_025, clock.now())
    }

    @Test
    fun `now extrapolates the measured drift between syncs`() {
        val time = AtomicLong(1_000)
        val clock = makeClock(time)
        clock.apply(listOf(Clock.Sample(offset = 10.0, rtt = 4.0, localTime = 1_000.0)))
        clock.apply(listOf(Clock.Sample(offset = 20.0, rtt = 4.0, localTime = 2_000.0)))
        time.set(3_000)
        assertEquals(30, clock.offset)
        assertEquals(3_030, clock.now())
    }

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
