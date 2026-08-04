package com.starfish.client

import com.starfish.client.testing.MockWebSocketTransport
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals

class ScheduledDeliveryTest {
    private fun makeClock(): Clock {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        val options = StarfishClientOptions(server = "ws://mock/starfish", webSocketFactory = { MockWebSocketTransport() })
        return Clock(Connection(options, scope), scope)
    }

    private fun syncedClock(): Clock =
        makeClock().apply {
            apply(listOf(Clock.Sample(offset = 0.0, rtt = 2.0, localTime = System.currentTimeMillis().toDouble())))
        }

    private fun cue(execAt: Long): StarfishFrame =
        StarfishFrame(
            header =
                StarfishHeader(
                    id = "cue",
                    resource = "topic",
                    method = "message",
                    kind = FrameKind.EVENT,
                    topic = "lights",
                    execAt = execAt,
                ),
        )

    @Test
    fun `holds a scheduled cue until execAt`() =
        runBlocking {
            val clock = syncedClock()
            val count = AtomicInteger(0)
            val scheduler = ScheduledDelivery(clock) { count.incrementAndGet() }

            scheduler.handle(cue(clock.now() + 120))
            delay(40)
            assertEquals(0, count.get())

            delay(150)
            assertEquals(1, count.get())
        }

    @Test
    fun `unsynced and past cues surface immediately`() {
        val count = AtomicInteger(0)

        val unsynced = ScheduledDelivery(makeClock()) { count.incrementAndGet() }
        unsynced.handle(cue(Long.MAX_VALUE))

        val synced = syncedClock()
        val past = ScheduledDelivery(synced) { count.incrementAndGet() }
        past.handle(cue(synced.now() - 1))

        assertEquals(2, count.get())
    }

    @Test
    fun `a frame without execAt surfaces immediately`() {
        val count = AtomicInteger(0)
        val scheduler = ScheduledDelivery(syncedClock()) { count.incrementAndGet() }
        scheduler.handle(
            StarfishFrame(
                header = StarfishHeader(id = "m", resource = "topic", method = "message", kind = FrameKind.EVENT, topic = "lights"),
            ),
        )
        assertEquals(1, count.get())
    }
}
