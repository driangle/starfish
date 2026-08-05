package com.starfish.client

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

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

/** Shared-state mutation operations (§12.1). Raw values carry dots on the wire. */
@Serializable
enum class StateOp {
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

/** Scope of a shared-state key: private to this client, or shared in the session. */
@Serializable
enum class StateScope {
    @SerialName("self")
    SELF,

    @SerialName("session")
    SESSION,
}
