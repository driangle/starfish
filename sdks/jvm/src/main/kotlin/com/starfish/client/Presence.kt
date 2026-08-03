package com.starfish.client

import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

/**
 * Ephemeral per-client session metadata (§11). Presence is always a full replace:
 * the caller sends the complete object each time, and peers' latest objects are
 * exposed keyed by client id.
 */
class Presence(
    private val connection: Connection,
    private val session: Session,
) {
    val presence = Observable<Map<String, JsonObject>>(emptyMap())

    private val current = LinkedHashMap<String, JsonObject>()

    fun set(payload: JsonElement) {
        val sessionName = session.require()
        val obj = payloadObject(payload)
        validatePayloadSize(StarfishJson.encodeToString(obj), Limits.MAX_PRESENCE_SIZE, "Presence")
        val frame = buildRequest(connection.idGen, "pres", "presence", "set", session = sessionName, payload = obj)
        connection.send(frame)
    }

    /**
     * Seeds peer presence from a join response's client list (§6.5), so the
     * presence map reflects sync-on-join without waiting for the next
     * `presence/updated` event. The local client's own entry is skipped —
     * presence tracks peers; a peer without presence set is left absent.
     */
    fun seed(clients: List<ClientInfo>) {
        val selfId = connection.clientId
        var changed = false
        for (client in clients) {
            val peerPresence = client.presence ?: continue
            if (client.id == selfId) continue
            current[client.id] = peerPresence
            changed = true
        }
        if (changed) presence.value = current.toMap()
    }

    fun handleFrame(frame: StarfishFrame) {
        if (frame.header.resource != "presence" || frame.header.method != "updated") return
        val from = frame.header.from ?: return
        val payload = frame.payload ?: return
        current[from] = payload
        presence.value = current.toMap()
    }

    fun clear() {
        current.clear()
        presence.value = emptyMap()
    }
}
