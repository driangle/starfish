package com.starfish.client.testing

import com.starfish.client.StarfishFrame
import com.starfish.client.WebSocketTransport
import com.starfish.client.decodeFrame
import com.starfish.client.encodeFrame
import kotlinx.coroutines.channels.Channel
import java.util.concurrent.CopyOnWriteArrayList

/**
 * In-memory [WebSocketTransport] for unit tests. Records outbound frames and lets
 * a test inject inbound frames directly or auto-respond via a [responder].
 */
class MockWebSocketTransport(
    private val responder: (StarfishFrame) -> List<StarfishFrame> = { emptyList() },
) : WebSocketTransport {
    val sent = CopyOnWriteArrayList<StarfishFrame>()
    private val inbound = Channel<String>(Channel.UNLIMITED)

    @Volatile
    var closed = false
        private set

    override fun send(text: String) {
        val frame = decodeFrame(text)
        sent.add(frame)
        responder(frame).forEach { inject(it) }
    }

    override suspend fun receive(): String = inbound.receive()

    override fun close(
        code: Int,
        reason: String?,
    ) {
        closed = true
        inbound.close()
    }

    fun inject(frame: StarfishFrame) {
        inbound.trySend(encodeFrame(frame))
    }

    /** The last outbound frame, or fails if none was sent. */
    fun last(): StarfishFrame = sent.last()

    fun sentWith(
        resource: String,
        method: String,
    ): StarfishFrame? = sent.firstOrNull { it.header.resource == resource && it.header.method == method }
}
