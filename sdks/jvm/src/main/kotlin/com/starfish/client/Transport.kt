package com.starfish.client

/** The transport a frame will be sent over. */
enum class Transport { WS, RTC }

/**
 * Chooses a transport for an outbound frame. This SDK implements the WebSocket
 * data plane only, so every frame goes over WebSocket. The signature keeps the
 * shape for the future WebRTC data-plane task, which will add peer-aware routing
 * for `message/send` and unreliable `topic/publish`.
 */
internal fun selectTransport(
    @Suppress("unused") frame: StarfishFrame,
): Transport = Transport.WS
