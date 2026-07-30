package com.starfish.client

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

/** SDK-level error codes. Wire errors carry their own server-defined codes. */
enum class ErrorCode {
    CONNECTION_FAILED,
    NOT_CONNECTED,
    DISCONNECTED,
    NO_SESSION,
    REQUEST_TIMEOUT,
    SERVER_ERROR,
    PAYLOAD_TOO_LARGE,
    TOPIC_NAME_TOO_LONG,
    VALIDATION_ERROR,
    CLOCK_SYNC_FAILED,
}

/**
 * The single exception type raised by the SDK. `code` is an SDK [ErrorCode] for
 * locally-detected failures, or the raw server code string for [ErrorCode.SERVER_ERROR].
 */
class StarfishException(
    val code: String,
    message: String,
    val resource: String? = null,
    val retry: Boolean? = null,
    val details: JsonElement? = null,
) : Exception(message) {
    constructor(
        code: ErrorCode,
        message: String,
        resource: String? = null,
        retry: Boolean? = null,
        details: JsonElement? = null,
    ) : this(code.name, message, resource, retry, details)
}

/** The on-the-wire error object nested under `payload.error` (§20.1). */
@Serializable
data class WireError(
    val code: String,
    val message: String,
    val resource: String? = null,
    val retry: Boolean? = null,
)
