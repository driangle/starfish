package com.starfish.client

import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class FrameIdTest {
    @Test
    fun `generates sequential ids with prefix`() {
        val gen = FrameIdGenerator()
        assertEquals("sub_1", gen.nextId("sub"))
        assertEquals("sub_2", gen.nextId("sub"))
        assertEquals("msg_3", gen.nextId())
    }

    @Test
    fun `reset restarts the counter`() {
        val gen = FrameIdGenerator()
        gen.nextId()
        gen.reset()
        assertEquals("msg_1", gen.nextId())
    }
}

class LimitsTest {
    @Test
    fun `oversized payload is rejected`() {
        val big = "x".repeat(Limits.MAX_PRESENCE_SIZE + 1)
        assertFailsWith<StarfishException> {
            validatePayloadSize(big, Limits.MAX_PRESENCE_SIZE, "Presence")
        }
    }

    @Test
    fun `payload at the limit is accepted`() {
        val ok = "x".repeat(Limits.MAX_PRESENCE_SIZE)
        validatePayloadSize(ok, Limits.MAX_PRESENCE_SIZE, "Presence")
    }

    @Test
    fun `long topic name is rejected`() {
        assertFailsWith<StarfishException> {
            validateTopicName("t".repeat(Limits.MAX_TOPIC_NAME_LENGTH + 1))
        }
    }
}

class EmitterTest {
    @Test
    fun `observable exposes current value and updates`() =
        runBlocking {
            val observable = Observable(0)
            assertEquals(0, observable.value)
            observable.value = 42
            assertEquals(42, observable.flow.first())
        }

    @Test
    fun `event stream delivers to a collector`() =
        runBlocking {
            val stream = EventStream<String>()
            val received = ArrayList<String>()
            val unsub = stream.flow.subscribe(this) { received.add(it) }
            // Let the collector start before emitting.
            kotlinx.coroutines.delay(50)
            stream.emit("hello")
            kotlinx.coroutines.delay(50)
            unsub()
            assertEquals(listOf("hello"), received)
        }
}

class BackoffTest {
    @Test
    fun `backoff is capped at maxDelay`() {
        val opts = ReconnectOptions(baseDelayMs = 1000, maxDelayMs = 5000)
        val delay = backoffDelayMs(attempt = 10, opts = opts)
        assertTrue(delay <= 5000, "delay $delay exceeded cap")
    }

    @Test
    fun `backoff grows with attempts`() {
        val opts = ReconnectOptions(baseDelayMs = 100, maxDelayMs = 100_000)
        assertTrue(backoffDelayMs(0, opts) < backoffDelayMs(5, opts))
    }
}

class TransportTest {
    @Test
    fun `data plane always selects websocket`() {
        val frame = buildRequest(FrameIdGenerator(), "x", "message", "send", to = FrameTarget.Single("a"))
        assertEquals(Transport.WS, selectTransport(frame))
    }
}
