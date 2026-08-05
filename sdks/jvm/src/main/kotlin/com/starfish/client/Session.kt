package com.starfish.client

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Tracks the current session and its client roster (§6). */
class Session(
    private val connection: Connection,
) {
    val clients = Observable<List<ClientInfo>>(emptyList())
    val peers = Observable<List<ClientInfo>>(emptyList())

    var current: String? = null
        private set

    private val roster = LinkedHashMap<String, ClientInfo>()

    suspend fun join(
        name: String,
        options: JoinOptions? = null,
    ): StarfishFrame {
        val payload =
            buildJsonObject {
                options?.create?.let { put("create", it) }
                options?.name?.let { put("name", it) }
                options?.role?.let { put("role", it) }
                options?.instance?.let { put("instance", it) }
                options?.meta?.let { put("meta", it) }
                // Send snapshot only when the caller opts in; an omitted snapshot
                // means no state snapshot (§6.5, server default "none").
                options?.snapshot?.let { snap ->
                    put("snapshot", buildJsonObject { put("state", snap.state.wire) })
                }
            }
        val frame =
            StarfishFrame(
                header =
                    StarfishHeader(
                        id = connection.idGen.nextId("join"),
                        resource = "session",
                        method = "join",
                        kind = FrameKind.REQUEST,
                        session = name,
                    ),
                payload = payload,
            )
        val response = connection.sendAndWait(frame)
        current = name
        roster.clear()
        (response.payload?.get("clients") as? JsonArray)?.forEach { element ->
            val info = StarfishJson.decodeFromJsonElement(ClientInfo.serializer(), element)
            roster[info.id] = info
        }
        publish()
        return response
    }

    fun leave() {
        val name = require()
        connection.send(
            StarfishFrame(
                header =
                    StarfishHeader(
                        id = connection.idGen.nextId("leave"),
                        resource = "session",
                        method = "leave",
                        kind = FrameKind.REQUEST,
                        session = name,
                    ),
            ),
        )
        current = null
        roster.clear()
        publish()
    }

    /** Returns the current session name, or throws if not joined. */
    fun require(): String = current ?: throw StarfishException(ErrorCode.NO_SESSION, "Not in a session. Call join() first.")

    fun handleFrame(frame: StarfishFrame) {
        if (frame.header.resource != "session") return
        when (frame.header.method) {
            "connected" -> {
                val client = frame.payload?.get("client") ?: return
                val info = StarfishJson.decodeFromJsonElement(ClientInfo.serializer(), client)
                roster[info.id] = info
                publish()
            }
            "disconnected" -> {
                val id = frame.payload?.str("clientId") ?: return
                roster.remove(id)
                publish()
            }
        }
    }

    /** Clears roster/session on disconnect without sending a leave frame. */
    fun clear() {
        current = null
        roster.clear()
        publish()
    }

    private fun publish() {
        val all = roster.values.toList()
        clients.value = all
        peers.value = all.filter { it.id != connection.clientId }
    }
}
