package com.starfish.client

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonObject
import java.util.concurrent.ConcurrentHashMap

/**
 * Correlates responses to requests by id. A caller awaits a request id; the
 * receive loop calls [resolve] with each inbound frame, matching on `replyTo`.
 * Error responses (`payload.status == "error"`) surface as a [StarfishException].
 */
class PendingRequests {
    private val pending = ConcurrentHashMap<String, CompletableDeferred<StarfishFrame>>()

    /** Registers a request id before its frame is sent, so no response is missed. */
    fun register(messageId: String): CompletableDeferred<StarfishFrame> {
        val deferred = CompletableDeferred<StarfishFrame>()
        pending[messageId] = deferred
        return deferred
    }

    /** Awaits the response for a previously [register]ed request, with a timeout. */
    suspend fun await(
        messageId: String,
        deferred: CompletableDeferred<StarfishFrame>,
        timeoutMs: Long,
    ): StarfishFrame =
        try {
            withTimeout(timeoutMs) { deferred.await() }
        } catch (_: TimeoutCancellationException) {
            throw StarfishException(
                ErrorCode.REQUEST_TIMEOUT,
                "Request $messageId timed out after ${timeoutMs}ms.",
            )
        } finally {
            pending.remove(messageId)
        }

    /** Returns true if the frame matched (and consumed) a pending request. */
    fun resolve(frame: StarfishFrame): Boolean {
        val replyTo = frame.header.replyTo ?: return false
        val deferred = pending.remove(replyTo) ?: return false
        if (frame.payload?.str("status") == "error") {
            deferred.completeExceptionally(toException(frame.payload))
        } else {
            deferred.complete(frame)
        }
        return true
    }

    /** Fails every in-flight request, e.g. when the connection drops. */
    fun rejectAll(error: Throwable) {
        val inflight = pending.values.toList()
        pending.clear()
        inflight.forEach { it.completeExceptionally(error) }
    }

    private fun toException(payload: JsonObject): StarfishException {
        val error = payload.obj("error")
        val wire = error?.let { StarfishJson.decodeFromJsonElement(WireError.serializer(), it) }
        return StarfishException(
            code = wire?.code ?: ErrorCode.SERVER_ERROR.name,
            message = wire?.message ?: "Server returned an error.",
            resource = wire?.resource,
            retry = wire?.retry,
            details = payload.element("details"),
        )
    }
}
