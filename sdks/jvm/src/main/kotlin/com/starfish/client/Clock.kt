package com.starfish.client

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock
import kotlin.math.max

/**
 * Server-clock synchronization (§22). Estimates the offset from filtered
 * round-trip samples using the minimum-RTT filter (§22.1), extrapolates drift
 * between syncs, re-syncs periodically, and exposes the uncertainty so callers
 * can decide whether the clock is tight enough to schedule against (§22.2).
 */
class Clock(
    private val connection: Connection,
    private val scope: CoroutineScope,
    private val localNow: () -> Long = { System.currentTimeMillis() },
) {
    internal data class Sample(
        val offset: Double,
        val rtt: Double,
        val localTime: Double,
    )

    private val lock = ReentrantLock()
    private var baseOffset = 0.0
    private var baseLocalTime: Double? = null
    private var driftRate = 0.0
    private var uncertainty = Double.POSITIVE_INFINITY
    private var resyncJob: Job? = null
    private var resyncPaused = false

    /** Drift-corrected offset between the local and server clocks, in milliseconds. */
    val offset: Long
        get() = lock.withLock { currentOffset(localNow().toDouble()).toLong() }

    /** Estimated uncertainty in milliseconds (≈ half the best round-trip time). */
    val error: Double
        get() = lock.withLock { uncertainty }

    /** Whether at least one sync round has completed successfully. */
    val synced: Boolean
        get() = lock.withLock { baseLocalTime != null }

    /** Current estimated server time in epoch milliseconds. */
    fun now(): Long {
        val local = localNow().toDouble()
        return lock.withLock { (local + currentOffset(local)).toLong() }
    }

    /**
     * Synchronize with at least five samples, keeping only the minimum-RTT
     * sample(s) as recommended by §22.1. Uses the four-timestamp form when the
     * server returns `serverRecvTime`/`serverSendTime`, otherwise treats
     * `serverTime` as the server clock at the round-trip midpoint.
     */
    suspend fun sync(samples: Int = DEFAULT_SAMPLES): Long {
        cancelResync()
        try {
            val collected = mutableListOf<Sample>()
            repeat(max(DEFAULT_SAMPLES, samples)) {
                val t1 = localNow()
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
                val t4 = localNow()
                val serverTime = response.payload?.long("serverTime") ?: return@repeat
                val serverRecv = response.payload?.long("serverRecvTime")
                val serverSend = response.payload?.long("serverSendTime")
                val rtt: Double
                val sampleOffset: Double
                if (serverRecv != null && serverSend != null) {
                    rtt = (t4 - t1 - (serverSend - serverRecv)).toDouble()
                    sampleOffset = ((serverRecv - t1) + (serverSend - t4)) / 2.0
                } else {
                    rtt = (t4 - t1).toDouble()
                    sampleOffset = serverTime - (t1 + rtt / 2.0)
                }
                if (rtt.isFinite() && rtt >= 0 && sampleOffset.isFinite()) {
                    collected.add(Sample(sampleOffset, rtt, (t1 + t4) / 2.0))
                }
            }
            if (collected.isEmpty()) {
                throw StarfishException(ErrorCode.CLOCK_SYNC_FAILED, "Clock sync failed: no valid server-time samples.")
            }
            apply(collected)
            return offset
        } finally {
            scheduleResyncIfNeeded()
        }
    }

    /**
     * Schedules [callback] to run at [serverTime] (server clock). The delay is
     * scaled by the measured drift rate so it lands on the server instant even as
     * the clocks diverge; a past time fires promptly.
     */
    fun at(
        serverTime: Long,
        callback: () -> Unit,
    ): Job {
        val rate = lock.withLock { max(DRIFT_FLOOR, 1 + driftRate) }
        val delayMs = max(0.0, (serverTime - now()) / rate).toLong()
        return scope.launch {
            delay(delayMs)
            callback()
        }
    }

    /** Pause periodic re-sync while the connection is unavailable. */
    fun pause() {
        lock.withLock { resyncPaused = true }
        cancelResync()
    }

    /** Resume periodic synchronization after reconnecting. */
    fun resume() {
        lock.withLock { resyncPaused = false }
        scheduleResyncIfNeeded()
    }

    internal fun apply(samples: List<Sample>) {
        val minRtt = samples.minOfOrNull { it.rtt } ?: return
        val best = samples.filter { it.rtt == minRtt }
        val nextOffset = best.sumOf { it.offset } / best.size
        val nextLocal = best.sumOf { it.localTime } / best.size
        lock.withLock {
            val previousLocal = baseLocalTime
            if (previousLocal != null && nextLocal > previousLocal) {
                driftRate = (nextOffset - baseOffset) / (nextLocal - previousLocal)
            }
            baseOffset = nextOffset
            baseLocalTime = nextLocal
            uncertainty = minRtt / 2.0
        }
    }

    /** Drift-extrapolated offset at [localTime]; must be called under [lock]. */
    private fun currentOffset(localTime: Double): Double {
        val base = baseLocalTime ?: return baseOffset
        return baseOffset + (localTime - base) * driftRate
    }

    private fun scheduleResyncIfNeeded() {
        lock.withLock {
            if (baseLocalTime == null || resyncPaused || resyncJob != null) return
            resyncJob =
                scope.launch {
                    delay(RESYNC_INTERVAL_MS)
                    lock.withLock { resyncJob = null }
                    runCatching { sync() }
                }
        }
    }

    private fun cancelResync() {
        val job = lock.withLock { resyncJob.also { resyncJob = null } }
        job?.cancel()
    }

    companion object {
        const val DEFAULT_SAMPLES = 5
        const val RESYNC_INTERVAL_MS = 30_000L
        private const val DRIFT_FLOOR = 1e-6
    }
}
