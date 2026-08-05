package com.starfish.client

/** Protocol payload-size and name-length limits (§26). Sizes are in bytes. */
object Limits {
    const val MAX_WS_MESSAGE_SIZE = 64 * 1024
    const val MAX_PRESENCE_SIZE = 8 * 1024
    const val MAX_STATE_VALUE_SIZE = 256 * 1024
    const val MAX_CLIENT_META_SIZE = 16 * 1024
    const val MAX_TOPIC_NAME_LENGTH = 128
    const val MAX_NAMESPACE_LENGTH = 128
    const val MAX_INSTANCE_LENGTH = 128
}

/**
 * Rejects a serialized payload that exceeds [limit] bytes before it reaches the
 * wire, so oversized frames fail locally rather than being dropped server-side.
 */
internal fun validatePayloadSize(
    json: String,
    limit: Int,
    label: String,
) {
    val size = json.toByteArray(Charsets.UTF_8).size
    if (size > limit) {
        throw StarfishException(
            ErrorCode.PAYLOAD_TOO_LARGE,
            "$label payload is $size bytes, exceeding the $limit byte limit.",
        )
    }
}

internal fun validateTopicName(topic: String) {
    if (topic.length > Limits.MAX_TOPIC_NAME_LENGTH) {
        throw StarfishException(
            ErrorCode.TOPIC_NAME_TOO_LONG,
            "Topic name is ${topic.length} chars, exceeding the ${Limits.MAX_TOPIC_NAME_LENGTH} char limit.",
        )
    }
}
