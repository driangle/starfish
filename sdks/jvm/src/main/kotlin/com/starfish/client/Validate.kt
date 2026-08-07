package com.starfish.client

import kotlinx.serialization.encodeToString

/** Serializes a frame to its JSON wire form, enforcing the WebSocket size limit. */
internal fun encodeFrame(frame: StarfishFrame): String {
    val json = StarfishJson.encodeToString(frame)
    validatePayloadSize(json, Limits.MAX_WS_MESSAGE_SIZE, "WebSocket message")
    return json
}

/** Parses a JSON wire message back into a frame. */
internal fun decodeFrame(text: String): StarfishFrame = StarfishJson.decodeFromString(text)

/**
 * Rejects an empty or whitespace-only required identifier (pool/policy names,
 * member ids) at the client boundary, where the error is actionable, rather than
 * sending it and having the server reject it mid-protocol.
 */
internal fun requireIdentifier(
    value: String,
    label: String,
): String {
    if (value.isBlank()) {
        throw StarfishException(ErrorCode.VALIDATION_ERROR, "$label must be a non-empty string.")
    }
    return value
}

/** Validates a pool `groupSize`: an integer of at least 2 (a group needs a pair). */
internal fun requireGroupSize(
    groupSize: Int,
    label: String,
) {
    if (groupSize < 2) {
        throw StarfishException(ErrorCode.VALIDATION_ERROR, "$label must be an integer of at least 2, got $groupSize.")
    }
}

/** Validates `pool.assign` groups: a non-empty list of non-empty member-id groups. */
internal fun requireGroups(
    groups: List<List<String>>,
    label: String,
) {
    if (groups.isEmpty()) {
        throw StarfishException(ErrorCode.VALIDATION_ERROR, "$label must be a non-empty list of member-id groups.")
    }
    groups.forEach { group ->
        if (group.isEmpty()) {
            throw StarfishException(ErrorCode.VALIDATION_ERROR, "$label groups must each be non-empty.")
        }
        group.forEach { requireIdentifier(it, "$label member id") }
    }
}
