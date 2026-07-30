package com.starfish.client

import kotlinx.coroutines.channels.Channel
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.util.concurrent.TimeUnit

/**
 * A text-only WebSocket, abstracted so the client can be pointed at a real
 * socket or an in-memory fake in tests. Implementations open on construction.
 */
interface WebSocketTransport {
    fun send(text: String)

    /** Suspends until the next inbound text message, or throws when closed. */
    suspend fun receive(): String

    fun close(
        code: Int,
        reason: String? = null,
    )
}

/** The default [WebSocketTransport], backed by OkHttp. */
class OkHttpWebSocketTransport(
    url: String,
    client: OkHttpClient = sharedClient,
) : WebSocketTransport {
    private val inbound = Channel<String>(Channel.UNLIMITED)
    private val socket: WebSocket

    init {
        val request = Request.Builder().url(url).build()
        socket =
            client.newWebSocket(
                request,
                object : WebSocketListener() {
                    override fun onMessage(
                        webSocket: WebSocket,
                        text: String,
                    ) {
                        inbound.trySend(text)
                    }

                    override fun onMessage(
                        webSocket: WebSocket,
                        bytes: ByteString,
                    ) {
                        inbound.trySend(bytes.utf8())
                    }

                    override fun onClosing(
                        webSocket: WebSocket,
                        code: Int,
                        reason: String,
                    ) {
                        inbound.close()
                    }

                    override fun onFailure(
                        webSocket: WebSocket,
                        t: Throwable,
                        response: Response?,
                    ) {
                        inbound.close(t)
                    }
                },
            )
    }

    override fun send(text: String) {
        socket.send(text)
    }

    override suspend fun receive(): String = inbound.receive()

    override fun close(
        code: Int,
        reason: String?,
    ) {
        socket.close(code, reason)
        inbound.close()
    }

    companion object {
        val sharedClient: OkHttpClient =
            OkHttpClient
                .Builder()
                .readTimeout(0, TimeUnit.MILLISECONDS)
                .pingInterval(20, TimeUnit.SECONDS)
                .build()
    }
}

/** Factory used when the caller does not supply their own transport. */
internal fun defaultWebSocketFactory(): (String) -> WebSocketTransport = { url -> OkHttpWebSocketTransport(url) }
