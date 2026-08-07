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
 * Server-originated data-plane error codes (§20.2), surfaced as
 * [StarfishException.code] strings so callers can branch on them:
 *
 * ```kotlin
 * if (e.code == ServerErrorCode.PROJECT_LOCKDOWN) { … }
 * ```
 *
 * Provisioning (control-plane) errors are HTTP status codes, not these codes,
 * and are never surfaced through [StarfishException].
 */
object ServerErrorCode {
    const val AUTH_REQUIRED = "auth.required"
    const val AUTH_FAILED = "auth.failed"
    const val PROJECT_FORBIDDEN = "project.forbidden"
    const val PROJECT_NOT_FOUND = "project.not_found"
    const val PROJECT_LOCKDOWN = "project.lockdown"
    const val SESSION_NOT_FOUND = "session.not_found"
    const val SESSION_AMBIGUOUS_INSTANCE = "session.ambiguous_instance"
    const val CLIENT_NOT_FOUND = "client.not_found"
    const val TOPIC_INVALID = "topic.invalid"
    const val TOPIC_NOT_SUBSCRIBED = "topic.not_subscribed"
    const val TRANSPORT_UNAVAILABLE = "transport.unavailable"
    const val RTC_FAILED = "rtc.failed"
    const val STATE_INVALID_OP = "state.invalid_op"
    const val STATE_CONFLICT = "state.conflict"
    const val STATE_INVALID_SUBSCRIPTION = "state.invalid_subscription"
    const val POOL_NOT_FOUND = "pool.not_found"
    const val POOL_NOT_MEMBER = "pool.not_member"
    const val POOL_TARGET_NOT_FOUND = "pool.target_not_found"
    const val POOL_MODE_MISMATCH = "pool.mode_mismatch"
    const val POOL_ROLE_REQUIRED = "pool.role_required"
    const val POOL_INVALID_GROUP = "pool.invalid_group"
    const val POOL_POLICY_NOT_FOUND = "pool.policy_not_found"
    const val POOL_POLICY_REQUIRED = "pool.policy_required"
    const val PAYLOAD_TOO_LARGE = "payload.too_large"
    const val PROTOCOL_INVALID_FRAME = "protocol.invalid_frame"
    const val PROTOCOL_UNSUPPORTED_VERSION = "protocol.unsupported_version"
    const val INTERNAL_ERROR = "internal_error"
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
