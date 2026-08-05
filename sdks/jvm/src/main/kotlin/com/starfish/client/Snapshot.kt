package com.starfish.client

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

/**
 * Shared-state snapshot mode requested on join (§6.5). [NONE] (default) omits the
 * state snapshot; [MANIFEST] returns `{key, version}` per session-scoped key;
 * [VALUES] returns the full current state inline. [wire] is the value sent to and
 * received from the server.
 */
@Serializable
enum class SnapshotStateMode(
    val wire: String,
) {
    @SerialName("none")
    NONE("none"),

    @SerialName("manifest")
    MANIFEST("manifest"),

    @SerialName("values")
    VALUES("values"),
}

/** Requests an opt-in join-time state snapshot (§6.5). */
data class SnapshotOptions(
    /**
     * Selects the shared-state snapshot mode. Peer presence is always returned on
     * the client list regardless.
     */
    val state: SnapshotStateMode = SnapshotStateMode.NONE,
)

/** One session-scoped key in the join snapshot (§6.5). */
@Serializable
data class JoinSnapshotEntry(
    val key: String,
    val version: Int,
    /**
     * The current value. Present only for a [SnapshotStateMode.VALUES] snapshot;
     * null for a manifest entry, or for a values entry the server capped down to
     * a manifest entry (§6.5), which the client must fetch explicitly via `get`.
     */
    val value: JsonElement? = null,
)

/** The join response's shared-state snapshot, present only when requested (§6.5). */
@Serializable
data class JoinSnapshot(
    val state: List<JoinSnapshotEntry> = emptyList(),
)

/**
 * The join-response shared-state snapshot (§6.5), or null when the response
 * carries none. Peer presence is surfaced separately on the client list.
 */
val StarfishFrame.joinSnapshot: JoinSnapshot?
    get() {
        val snapshot = payload?.get("snapshot") ?: return null
        return StarfishJson.decodeFromJsonElement(JoinSnapshot.serializer(), snapshot)
    }
