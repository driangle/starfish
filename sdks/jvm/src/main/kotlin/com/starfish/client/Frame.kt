package com.starfish.client

import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonEncoder
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** The three kinds of frame in the protocol (§4.2). */
@Serializable
enum class FrameKind {
    @SerialName("request")
    REQUEST,

    @SerialName("response")
    RESPONSE,

    @SerialName("event")
    EVENT,
}

/**
 * A direct-message recipient: either a single client id or several. Serializes
 * as a bare string or a string array to match the protocol's `to` header.
 */
@Serializable(with = FrameTargetSerializer::class)
sealed class FrameTarget {
    data class Single(
        val id: String,
    ) : FrameTarget()

    data class Multiple(
        val ids: List<String>,
    ) : FrameTarget()

    companion object {
        fun of(id: String): FrameTarget = Single(id)

        fun of(ids: List<String>): FrameTarget = Multiple(ids)
    }
}

internal object FrameTargetSerializer : KSerializer<FrameTarget> {
    override val descriptor: SerialDescriptor = JsonArray.serializer().descriptor

    override fun serialize(
        encoder: Encoder,
        value: FrameTarget,
    ) {
        val output = encoder as? JsonEncoder ?: error("FrameTarget requires JSON")
        when (value) {
            is FrameTarget.Single -> output.encodeJsonElement(JsonPrimitive(value.id))
            is FrameTarget.Multiple ->
                output.encodeJsonElement(JsonArray(value.ids.map { JsonPrimitive(it) }))
        }
    }

    override fun deserialize(decoder: Decoder): FrameTarget {
        val input = decoder as? JsonDecoder ?: error("FrameTarget requires JSON")
        return when (val element = input.decodeJsonElement()) {
            is JsonArray -> FrameTarget.Multiple(element.mapNotNull { (it as? JsonPrimitive)?.contentOrNull })
            is JsonPrimitive -> FrameTarget.Single(element.content)
            else -> error("Invalid `to` header: $element")
        }
    }
}

/** Protocol frame header (§4). App data never goes here — only in the payload. */
@Serializable
data class StarfishHeader(
    val v: Int? = null,
    val id: String,
    val resource: String,
    val method: String,
    val kind: FrameKind,
    val ts: Long? = null,
    val session: String? = null,
    val from: String? = null,
    val to: FrameTarget? = null,
    val topic: String? = null,
    val replyTo: String? = null,
    val delivery: DeliveryOptions? = null,
    val priority: Priority? = null,
    val ttl: Long? = null,
    // Server time (ms since epoch) at which a receiver should surface this frame.
    // Held locally against the synced clock until then; forwarded immediately by
    // the server (§22.3).
    val execAt: Long? = null,
    val meta: JsonObject? = null,
    // On an outbound topic/publish, asks the server to cache the message as the
    // topic's last value and replay it to future subscribers (§8.4).
    val retain: Boolean? = null,
    // Set by the server on a delivered topic/message to mark it as a replayed
    // cached value rather than a live publish (§8.4). Live messages never carry it.
    val retained: Boolean? = null,
)

/** The universal envelope: a header plus an optional application payload (§4). */
@Serializable
data class StarfishFrame(
    val header: StarfishHeader,
    val payload: JsonObject? = null,
)
