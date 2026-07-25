import Foundation

// Shared transport routing for outbound message/topic frames. Chooses WS or RTC
// via selectTransport and delivers accordingly. Mirrors the Go SDK's
// messagingManager.route / topicManager.route.

/// Sends a frame over the transport chosen by `selectTransport`. When RTC is
/// disabled the frame always goes over the WebSocket.
func routeFrame(
    _ frame: StarfishFrame,
    delivery: DeliveryOptions?,
    connection: Connection,
    rtc: RTCManager?,
    topicPeers: @escaping (String) -> [String]
) throws {
    guard let rtc = rtc else {
        try connection.send(frame)
        return
    }

    let state = ComposedRTCState(manager: rtc, topicPeers: topicPeers)
    let decision = try selectTransport(frame: frame, delivery: delivery, rtcState: state)

    switch decision {
    case .rtc(let peers):
        let channel = rtcChannel(for: delivery)
        var firstError: Error?
        for peer in peers {
            do {
                try rtc.sendToPeer(peerId: peer, channel: channel, frame: frame)
            } catch {
                if firstError == nil { firstError = error }
            }
        }
        if let firstError = firstError { throw firstError }
    case .ws:
        try connection.send(frame)
    }
}

/// Maps a delivery reliability to a data-channel label: unreliable rides the
/// stream channel, everything else the control channel.
private func rtcChannel(for delivery: DeliveryOptions?) -> String {
    delivery?.reliability == .unreliable ? RTCChannel.stream : RTCChannel.control
}
