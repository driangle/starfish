package com.starfish.client

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull

/**
 * The single JSON codec for all wire traffic. Unknown server keys are ignored,
 * and defaults/nulls are omitted so optional header fields don't appear as
 * `null` on the wire.
 */
internal val StarfishJson =
    Json {
        ignoreUnknownKeys = true
        encodeDefaults = false
        explicitNulls = false
    }

/**
 * Normalizes an app payload into a JSON object. Objects pass through unchanged;
 * scalars/arrays are wrapped as `{"data": value}` so every frame payload is an
 * object, matching the other SDKs' wire compatibility rule.
 */
internal fun payloadObject(value: JsonElement): JsonObject =
    when (value) {
        is JsonObject -> value
        else -> buildJsonObject { put("data", value) }
    }

internal fun JsonObject.str(key: String): String? {
    val prim = this[key] as? JsonPrimitive ?: return null
    return if (prim.isString) prim.content else null
}

internal fun JsonObject.int(key: String): Int? = (this[key] as? JsonPrimitive)?.intOrNull

internal fun JsonObject.long(key: String): Long? = (this[key] as? JsonPrimitive)?.longOrNull

internal fun JsonObject.bool(key: String): Boolean? = (this[key] as? JsonPrimitive)?.booleanOrNull

internal fun JsonObject.obj(key: String): JsonObject? = this[key] as? JsonObject

internal fun JsonObject.element(key: String): JsonElement? = this[key]
