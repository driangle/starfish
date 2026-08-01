import Foundation

/// The WebRTC data plane (spec §15). Reachable via `StarfishClient.rtc`, which is
/// `nil` unless RTC was enabled by passing `RTCOptions` in
/// `StarfishClientOptions` — so "RTC not enabled" is a `nil` sub-object rather
/// than a thrown error, matching `StarfishClient.media`.
///
/// Peers exchange application data over labelled data channels
/// (`RTCChannel.control` / `.stream` / `.state`). This is a thin facade over the
/// internal signaling/orchestration engine.
public final class RTC: @unchecked Sendable {
    private let manager: RTCManager

    init(manager: RTCManager) {
        self.manager = manager
    }

    /// Establish a WebRTC connection to a peer. When no channels are given the
    /// three standard channels (control/stream/state) are created.
    public func connect(peerId: String, channels: [String] = []) throws {
        try manager.connect(peerId: peerId, channels: channels)
    }

    /// Tear down the WebRTC connection to a peer.
    public func disconnect(peerId: String) {
        manager.disconnect(peerId: peerId)
    }

    /// Deliver a payload directly to a peer over the given data-channel label
    /// (e.g. `RTCChannel.control`).
    public func send(peerId: String, channel: String, payload: [String: AnyCodable]) throws {
        try manager.send(peerId: peerId, channel: channel, payload: payload)
    }

    /// A snapshot of all WebRTC peer connections.
    public func peers() -> [RTCPeerInfo] {
        manager.rtcPeers()
    }

    /// Whether a peer has an established RTC connection.
    public func isPeerConnected(_ peerId: String) -> Bool {
        manager.isPeerConnected(peerId)
    }

    /// The IDs of all connected RTC peers.
    public func connectedPeers() -> [String] {
        manager.getConnectedPeerIds()
    }

    /// Register a handler invoked whenever the RTC peer set or a peer's state
    /// changes. Returns an unsubscribe closure.
    @discardableResult
    public func onPeersChange(_ handler: @escaping @Sendable ([RTCPeerInfo]) -> Void) -> Unsubscribe {
        manager.onPeersChange(handler)
    }

    /// The underlying peer connection for a peer, or nil. Escape hatch for
    /// advanced use (e.g. adding media tracks) not covered by the SDK surface.
    public func peerConnection(_ peerId: String) -> PeerConnectionLike? {
        manager.getPeerConnection(peerId)
    }
}
