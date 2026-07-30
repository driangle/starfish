package com.starfish.client

import kotlinx.serialization.json.JsonElement

/** Direct messaging (§9) and session broadcast (§10). Both are fire-and-forget. */
class Messaging(
    private val connection: Connection,
    private val session: Session,
) {
    /** Inbound `message/message` deliveries (direct sends and broadcasts). */
    val messages = EventStream<StarfishFrame>()

    fun send(
        to: FrameTarget,
        payload: JsonElement,
        options: HeaderOptions? = null,
    ) {
        val sessionName = session.require()
        val frame =
            buildRequest(
                connection.idGen,
                "send",
                "message",
                "send",
                session = sessionName,
                to = to,
                options = options,
                payload = payloadObject(payload),
            )
        connection.send(frame)
    }

    fun broadcast(
        payload: JsonElement,
        options: HeaderOptions? = null,
    ) {
        val sessionName = session.require()
        val frame =
            buildRequest(
                connection.idGen,
                "bcast",
                "session",
                "broadcast",
                session = sessionName,
                options = options,
                payload = payloadObject(payload),
            )
        connection.send(frame)
    }

    fun handleFrame(frame: StarfishFrame) {
        if (frame.header.resource == "message" && frame.header.method == "message") {
            messages.emit(frame)
        }
    }
}
