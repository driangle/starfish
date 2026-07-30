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
