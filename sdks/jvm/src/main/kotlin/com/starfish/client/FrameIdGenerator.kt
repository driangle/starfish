package com.starfish.client

import java.util.concurrent.atomic.AtomicLong

/**
 * Generates frame ids unique within a connection: `prefix_N` with a shared
 * monotonic counter (§4.5). Each module uses a distinct prefix for readability.
 */
class FrameIdGenerator {
    private val counter = AtomicLong(0)

    fun nextId(prefix: String = "msg"): String = "${prefix}_${counter.incrementAndGet()}"

    fun reset() {
        counter.set(0)
    }
}
