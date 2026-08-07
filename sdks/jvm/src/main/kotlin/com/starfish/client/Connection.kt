package com.starfish.client

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.math.min
import kotlin.math.pow
import kotlin.random.Random

/**
 * Owns the WebSocket lifecycle: hello/welcome handshake, the receive loop, resume,
 * and exponential-backoff reconnection. Every module sends frames through here.
 */
class Connection(
    private val options: StarfishClientOptions,
    private val scope: CoroutineScope,
) {
    val idGen = FrameIdGenerator()
    val state = Observable(ConnectionState.DISCONNECTED)
    val frames = EventStream<StarfishFrame>()

    var clientId: String? = null
        private set

    /** Effective Project bound by the server (§3.5), echoed from the welcome. */
    var project: String? = null
        private set
    var heartbeatIntervalMs: Long = 15_000
        private set

    private val pending = PendingRequests()
    private val factory = options.webSocketFactory ?: defaultWebSocketFactory()
    private var transport: WebSocketTransport? = null
    private var receiveJob: Job? = null
    private var resumeToken: String? = null
    private var everConnected = false
    private var closedByUser = false

    // The Project to declare at the next handshake (§3.5.1). Seeded from options
    // and overridable via connect(project) until the connection is established.
    private var requestedProject: String? = options.project

    val defaultTimeoutMs = 10_000L

    suspend fun connect(project: String? = null): StarfishFrame {
        if (project != null) requestedProject = project
        closedByUser = false
        return openAndHandshake(reconnecting = false)
    }

    fun disconnect() {
        closedByUser = true
        receiveJob?.cancel()
        transport?.close(1000, "client disconnect")
        transport = null
        pending.rejectAll(StarfishException(ErrorCode.DISCONNECTED, "Client disconnected."))
        state.value = ConnectionState.DISCONNECTED
    }

    /** Fire-and-forget send. Throws if not connected. */
    fun send(frame: StarfishFrame) {
        val t = transport ?: throw StarfishException(ErrorCode.NOT_CONNECTED, "Not connected.")
        t.send(encodeFrame(frame))
    }

    /** Sends a request and suspends until its response (or an error/timeout). */
    suspend fun sendAndWait(
        frame: StarfishFrame,
        timeoutMs: Long = defaultTimeoutMs,
    ): StarfishFrame {
        val t = transport ?: throw StarfishException(ErrorCode.NOT_CONNECTED, "Not connected.")
        val id = frame.header.id
        val deferred = pending.register(id)
        try {
            t.send(encodeFrame(frame))
        } catch (e: Throwable) {
            deferred.completeExceptionally(e)
        }
        return pending.await(id, deferred, timeoutMs)
    }

    private suspend fun openAndHandshake(reconnecting: Boolean): StarfishFrame {
        state.value = if (reconnecting) ConnectionState.RECONNECTING else ConnectionState.CONNECTING
        val t = factory(options.server)
        transport = t
        startReceiveLoop(t)
        try {
            val hello = helloFrame()
            val welcome = sendAndWait(hello)
            applyWelcome(welcome)
            everConnected = true
            state.value = ConnectionState.CONNECTED
            return welcome
        } catch (e: Throwable) {
            receiveJob?.cancel()
            t.close(1000, "handshake failed")
            transport = null
            throw e
        }
    }

    private fun helloFrame(): StarfishFrame =
        StarfishFrame(
            header =
                StarfishHeader(
                    v = PROTOCOL_VERSION,
                    id = idGen.nextId("hello"),
                    resource = "client",
                    method = "hello",
                    kind = FrameKind.REQUEST,
                ),
            payload = buildHelloPayload(options, resumeToken, requestedProject),
        )

    private fun applyWelcome(frame: StarfishFrame) {
        val p = frame.payload ?: return
        clientId = p.str("clientId") ?: clientId
        project = p.str("project") ?: project
        resumeToken = p.str("resumeToken") ?: resumeToken
        p.long("heartbeatInterval")?.let { heartbeatIntervalMs = it }
    }

    private fun startReceiveLoop(t: WebSocketTransport) {
        receiveJob =
            scope.launch {
                try {
                    while (isActive) {
                        // A transport receive failure means the socket closed and
                        // must reach the reconnect handler. Only malformed frames
                        // are safe to ignore and continue past.
                        val text = t.receive()
                        val frame = runCatching { decodeFrame(text) }.getOrNull() ?: continue
                        if (!pending.resolve(frame)) frames.emit(frame)
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Throwable) {
                    onSocketClosed()
                }
            }
    }

    private fun onSocketClosed() {
        pending.rejectAll(StarfishException(ErrorCode.DISCONNECTED, "Connection lost."))
        transport = null
        if (closedByUser || !everConnected || !options.reconnect.enabled) {
            state.value = ConnectionState.DISCONNECTED
            return
        }
        scope.launch { reconnectLoop() }
    }

    private suspend fun reconnectLoop() {
        state.value = ConnectionState.RECONNECTING
        val opts = options.reconnect
        var attempt = 0
        while (!closedByUser && attempt < opts.maxRetries) {
            delay(backoffDelayMs(attempt, opts))
            if (closedByUser) break
            try {
                openAndHandshake(reconnecting = true)
                return
            } catch (_: Throwable) {
                attempt++
            }
        }
        state.value = ConnectionState.DISCONNECTED
    }
}

/** `min(base * 2^attempt + jitter, maxDelay)` — full-jitter exponential backoff. */
internal fun backoffDelayMs(
    attempt: Int,
    opts: ReconnectOptions,
): Long {
    val exponential = opts.baseDelayMs * 2.0.pow(attempt)
    val jitter = Random.nextDouble(0.0, opts.baseDelayMs.toDouble())
    return min(exponential + jitter, opts.maxDelayMs.toDouble()).toLong()
}
