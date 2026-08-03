package com.starfish.client

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

/** Observable connection lifecycle state. */
enum class ConnectionState { DISCONNECTED, CONNECTING, CONNECTED, RECONNECTING }

@Serializable
enum class Reliability {
    /**
     * In-order delivery over the connection's reliable lane. Connection-scoped:
     * frames in flight during a reconnect may be lost and are not retransmitted
     * (spec §5.3).
     */
    @SerialName("reliable")
    RELIABLE,

    @SerialName("unreliable")
    UNRELIABLE,

    @SerialName("latest")
    LATEST,
}

@Serializable
enum class Ordering {
    @SerialName("ordered")
    ORDERED,

    @SerialName("unordered")
    UNORDERED,
}

@Serializable
enum class PreferredTransport {
    @SerialName("ws")
    WS,

    @SerialName("rtc")
    RTC,

    @SerialName("auto")
    AUTO,
}

@Serializable
enum class Priority {
    @SerialName("low")
    LOW,

    @SerialName("normal")
    NORMAL,

    @SerialName("high")
    HIGH,

    @SerialName("critical")
    CRITICAL,
}

/** Shared-data mutation operations (§12.1). Raw values carry dots on the wire. */
@Serializable
enum class DataOp {
    @SerialName("replace")
    REPLACE,

    @SerialName("merge")
    MERGE,

    @SerialName("set.add")
    SET_ADD,

    @SerialName("set.remove")
    SET_REMOVE,

    @SerialName("list.add")
    LIST_ADD,

    @SerialName("list.remove")
    LIST_REMOVE,

    @SerialName("counter.add")
    COUNTER_ADD,

    @SerialName("delete")
    DELETE,
}

/** Scope of a shared-data key: private to this client, or shared in the session. */
@Serializable
enum class DataScope {
    @SerialName("self")
    SELF,

    @SerialName("session")
    SESSION,
}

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
    val namespace: String? = null,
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
     * Opt-in join-time state snapshot (§6.5). Null omits it (no data snapshot);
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

data class SaveOptions(
    val key: String,
    val scope: DataScope,
    val op: DataOp,
    val data: JsonElement? = null,
    val expectedVersion: Int? = null,
)

data class DataResult(
    val key: String,
    val scope: DataScope,
    val data: JsonElement? = null,
    val version: Int,
)

/** Filter for `events(...)`: matches on any non-null field. */
data class EventFilter(
    val resource: String? = null,
    val method: String? = null,
    val topic: String? = null,
    val from: String? = null,
)
