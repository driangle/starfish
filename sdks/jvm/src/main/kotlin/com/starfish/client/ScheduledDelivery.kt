package com.starfish.client

import kotlinx.coroutines.Job
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

/**
 * Receiver-side scheduler for timed cues (§22.3). Holds a frame carrying
 * `execAt` until the synced clock reaches that server instant, then surfaces it
 * through the normal dispatch path. Frames without `execAt`, an `execAt` already
 * in the past, or an unsynced clock surface immediately.
 */
internal class ScheduledDelivery(
    private val clock: Clock,
    private val dispatch: (StarfishFrame) -> Unit,
) {
    private val pending = ConcurrentHashMap<Long, Job>()
    private val ids = AtomicLong(0)

    fun handle(frame: StarfishFrame) {
        val header = frame.header
        val schedulable =
            (header.resource == "topic" && header.method == "message") ||
                (header.resource == "message" && header.method == "message") ||
                (header.resource == "session" && header.method == "broadcast")
        val execAt = header.execAt
        if (!schedulable || execAt == null || !clock.synced) {
            dispatch(frame)
            return
        }
        val current = clock.now()
        if (execAt <= current) {
            dispatch(frame)
            return
        }

        val target = minOf(execAt, current + MAX_HORIZON_MS)
        val id = ids.incrementAndGet()
        pending[id] =
            clock.at(target) {
                pending.remove(id)
                dispatch(frame)
            }
    }

    /** Cancel and drop every held cue (e.g. on disconnect). */
    fun clear() {
        pending.values.forEach { it.cancel() }
        pending.clear()
    }

    companion object {
        const val MAX_HORIZON_MS = 5L * 60_000
    }
}
