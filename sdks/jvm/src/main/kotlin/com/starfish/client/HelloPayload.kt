package com.starfish.client

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * Builds the `client/hello` payload (§3). A resume hello carries only the resume
 * token — it already binds the namespace — while an initial hello declares the
 * client identity, capabilities, auth, and (optionally) the requested namespace.
 */
internal fun buildHelloPayload(
    options: StarfishClientOptions,
    resumeToken: String?,
): JsonObject {
    if (resumeToken != null) {
        return buildJsonObject {
            putJsonArray("versions") { add(PROTOCOL_VERSION) }
            put("resumeToken", resumeToken)
            putJsonObject("capabilities") { put("rtc", false) }
        }
    }
    return buildJsonObject {
        putJsonArray("versions") { add(PROTOCOL_VERSION) }
        putJsonObject("client") {
            put("name", options.client?.name ?: "starfish-client")
            put("role", options.client?.role ?: "default")
            options.client?.meta?.let { put("meta", it) }
        }
        putJsonObject("capabilities") { put("rtc", false) }
        putJsonObject("auth") { put("type", options.auth?.type ?: "none") }
        options.namespace?.let { put("namespace", it) }
    }
}

internal const val PROTOCOL_VERSION = 1
