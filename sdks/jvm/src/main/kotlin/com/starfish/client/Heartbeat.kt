package com.starfish.client

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Sends application-level `heartbeat/ping` frames on the interval negotiated in
 * the welcome (§21). Fire-and-forget: the matching pong is ignored.
 */
class Heartbeat(
    private val connection: Connection,
    private val scope: CoroutineScope,
) {
    private var job: Job? = null

    fun start() {
        stop()
        job =
            scope.launch {
                while (isActive) {
                    delay(connection.heartbeatIntervalMs)
                    runCatching { connection.send(pingFrame()) }
                }
            }
    }

    fun stop() {
        job?.cancel()
        job = null
    }

    private fun pingFrame(): StarfishFrame =
        StarfishFrame(
            header =
                StarfishHeader(
                    id = connection.idGen.nextId("ping"),
                    resource = "heartbeat",
                    method = "ping",
                    kind = FrameKind.REQUEST,
                    ts = System.currentTimeMillis(),
                ),
        )
}
