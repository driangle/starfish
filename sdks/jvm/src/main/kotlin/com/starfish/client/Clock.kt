package com.starfish.client

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.max

/**
 * NTP-style clock synchronization (§22). Estimates the server-clock offset from
 * round-trip samples and takes the median to reject outliers.
 */
class Clock(
    private val connection: Connection,
    private val scope: CoroutineScope,
) {
    var offset: Long = 0
        private set

    /** Current estimated server time in epoch milliseconds. */
    fun now(): Long = System.currentTimeMillis() + offset

    suspend fun sync(samples: Int = DEFAULT_SAMPLES): Long {
        val offsets = mutableListOf<Long>()
        repeat(samples) {
            val t1 = System.currentTimeMillis()
            val frame =
                StarfishFrame(
                    header =
                        StarfishHeader(
                            id = connection.idGen.nextId("clock"),
                            resource = "clock",
                            method = "sync",
                            kind = FrameKind.REQUEST,
                            ts = t1,
                        ),
                )
            val response = connection.sendAndWait(frame)
            val t4 = System.currentTimeMillis()
            val serverTime = response.payload?.long("serverTime")
            if (serverTime != null) {
                val rtt = t4 - t1
                offsets.add(serverTime + rtt / 2 - t4)
            }
        }
        if (offsets.isEmpty()) {
            throw StarfishException(ErrorCode.CLOCK_SYNC_FAILED, "Clock sync failed: no server time in $samples sample(s).")
        }
        offsets.sort()
        offset = offsets[offsets.size / 2]
        return offset
    }

    /**
     * Schedules [callback] to run at [serverTime] (server clock). The offset is
     * captured now; a later [sync] won't retime an already-scheduled callback.
     */
    fun at(
        serverTime: Long,
        callback: () -> Unit,
    ): Job {
        val localTime = serverTime - offset
        val delayMs = max(0, localTime - System.currentTimeMillis())
        return scope.launch {
            delay(delayMs)
            callback()
        }
    }

    companion object {
        const val DEFAULT_SAMPLES = 5
    }
}
