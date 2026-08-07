package com.starfish.client

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

// Wire-protocol enums (Reliability, Ordering, Priority, StateOp, …) and the
// ConnectionState lifecycle enum live in Enums.kt.

@Serializable
data class DeliveryOptions(
    val reliability: Reliability? = null,
    val ordering: Ordering? = null,
    val preferTransport: PreferredTransport? = null,
    val fallback: Boolean? = null,
    val includeSelf: Boolean? = null,
    val requireAck: Boolean? = null,
)

/** Per-message header overrides for publish/send/broadcast. */
data class HeaderOptions(
    val delivery: DeliveryOptions? = null,
    val priority: Priority? = null,
    val ttl: Long? = null,
    /**
     * Server time (ms since epoch) at which receivers should surface this
     * message (§22.3). Receivers hold it against their synced clock until then;
     * unsynced receivers, or an `execAt` already past, surface on arrival.
     */
    val execAt: Long? = null,
    val meta: JsonObject? = null,
)

@Serializable
data class ClientIdentity(
    val name: String? = null,
    val role: String? = null,
    val meta: JsonObject? = null,
)

@Serializable
data class AuthConfig(
    val type: String = "none",
    val token: String? = null,
)

/** Auto-reconnect tuning. Delays are in milliseconds. */
data class ReconnectOptions(
    val enabled: Boolean = true,
    val maxRetries: Int = Int.MAX_VALUE,
    val baseDelayMs: Long = 1_000,
    val maxDelayMs: Long = 30_000,
)

/** Top-level client configuration. `webSocketFactory` is the transport seam. */
data class StarfishClientOptions(
    val server: String,
    /**
     * The Project this connection is scoped to (§3.5). All sessions and pools
     * resolve within it. Omit for the reserved `"default"` Project. The effective
     * Project assigned by the server is exposed on [StarfishClient.project].
     *
     * A Project provisioned through the control-plane API is *declared* (it owns
     * matchmaking policies and may be locked down); one that has not is *implicit*
     * and behaves permissively (§3.5.2).
     */
    val project: String? = null,
    val client: ClientIdentity? = null,
    val auth: AuthConfig? = null,
    val reconnect: ReconnectOptions = ReconnectOptions(),
    val webSocketFactory: ((String) -> WebSocketTransport)? = null,
)

data class JoinOptions(
    val name: String? = null,
    val role: String? = null,
    val meta: JsonObject? = null,
    val create: Boolean? = null,
    val instance: String? = null,
    /**
     * Opt-in join-time state snapshot (§6.5). Null omits it (no state snapshot);
     * peer presence comes back on the client list either way.
     */
    val snapshot: SnapshotOptions? = null,
)

@Serializable
data class ClientInfo(
    val id: String,
    val name: String? = null,
    val role: String? = null,
    val meta: JsonObject? = null,
    /**
     * The peer's current presence (§11), when set. Populated from the join
     * response for presence sync-on-join (§6.5); null if the peer has none.
     */
    val presence: JsonObject? = null,
)

data class SetOptions(
    val key: String,
    val scope: StateScope,
    val op: StateOp,
    val value: JsonElement? = null,
    val expectedVersion: Int? = null,
)

data class StateResult(
    val key: String,
    val scope: StateScope,
    val value: JsonElement? = null,
    val version: Int,
)

/** Filter for `events(...)`: matches on any non-null field. */
data class EventFilter(
    val resource: String? = null,
    val method: String? = null,
    val topic: String? = null,
    val from: String? = null,
)
