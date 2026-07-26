import Foundation

/// The realtime media-plane facade (mesh topology, spec §18, RFC 0001). Clients
/// `share` a local `MediaTrack` scoped to the whole session, a subset of peers,
/// or a topic, and receive remote tracks as `RemoteStream(peerId, topic, track)`.
/// Renegotiation and glare are handled by the RTC layer (spec §18.3).
///
/// It is a thin facade over the outbound `MediaPublisher` and inbound
/// `MediaReceiver`: it maps session membership churn (from the RTC peers handler)
/// to both and routes the control frames (`media.map`, `topic/peers`).
public final class Media: @unchecked Sendable {
    private let publisher: MediaPublisher
    private let receiver: MediaReceiver
    private let subscribeTopic: @Sendable (String) async throws -> Void
    private let unsubscribeTopic: @Sendable (String) throws -> Void

    private let lock = NSLock()
    private var connectedPeers: Set<String> = []

    init(
        rtc: RTCManager,
        session: @escaping @Sendable () -> String?,
        clientId: @escaping @Sendable () -> String?,
        idGen: FrameIDGenerator,
        sendFrame: @escaping @Sendable (StarfishFrame) throws -> Void,
        subscribeTopic: @escaping @Sendable (String) async throws -> Void,
        unsubscribeTopic: @escaping @Sendable (String) throws -> Void
    ) {
        self.publisher = MediaPublisher(
            rtc: rtc, session: session, clientId: clientId, idGen: idGen, sendFrame: sendFrame
        )
        self.receiver = MediaReceiver()
        self.subscribeTopic = subscribeTopic
        self.unsubscribeTopic = unsubscribeTopic

        rtc.onRemoteTrack = { [weak self] peerId, track in
            self?.receiver.handleRemoteTrack(peerId: peerId, track: track)
        }
        rtc.onPeersChange { [weak self] peers in
            self?.handlePeersChange(peers)
        }
    }

    /// Shares a local media track. Pass nil options (or leave both `to` and
    /// `topic` unset) to share to the whole session.
    @discardableResult
    public func share(_ track: MediaTrack, options: ShareOptions? = nil) -> Publication {
        publisher.share(track: track, scope: resolveScope(options))
    }

    /// Declares interest in a media topic, reusing the data-topic subscription
    /// authority (spec §18.3).
    public func subscribe(topic: String) async throws {
        try await subscribeTopic(topic)
    }

    /// Withdraws interest in a media topic.
    public func unsubscribe(topic: String) throws {
        try unsubscribeTopic(topic)
    }

    /// A snapshot of all current inbound streams.
    public var remoteStreams: [RemoteStream] { receiver.remoteStreams() }

    /// A reactive stream of the full inbound-stream set, emitted on every change —
    /// the `media.remoteStreams` publisher (RFC 0001 §7).
    public var remoteStreams$: AsyncStream<[RemoteStream]> { receiver.remote$.stream }

    /// An async stream yielding each `RemoteStream`: those already known, then each
    /// new one as it arrives. Each call returns an independent stream.
    public func streams() -> AsyncStream<RemoteStream> { receiver.streams() }

    /// Registers a handler invoked when a new remote stream arrives. Returns an
    /// unsubscribe closure.
    @discardableResult
    public func onStream(_ handler: @escaping @Sendable (RemoteStream) -> Void) -> Unsubscribe {
        receiver.onStream(handler)
    }

    /// Registers a handler invoked when a remote stream ends (e.g. its peer
    /// disconnects). Returns an unsubscribe closure.
    @discardableResult
    public func onStreamEnded(_ handler: @escaping @Sendable (RemoteStream) -> Void) -> Unsubscribe {
        receiver.onStreamEnded(handler)
    }

    /// Routes control-plane frames relevant to media: the `media.map` track↔topic
    /// tag (over the control data channel) and `topic/peers` (over the WebSocket).
    func handleFrame(_ frame: StarfishFrame) {
        switch (frame.header.resource, frame.header.method) {
        case ("media", "map"):
            receiver.handleMediaMap(frame)
        case ("topic", "peers"):
            guard let topic = frame.header.topic else { return }
            let subscribers = (frame.payloadValue("subscribers") as? [String]) ?? []
            publisher.setTopicSubscribers(topic, subscribers)
        default:
            break
        }
    }

    /// Diffs the connected-peer set and drives publisher/receiver membership churn
    /// (spec §18.3).
    private func handlePeersChange(_ peers: [RTCPeerInfo]) {
        let now = Set(peers.filter { $0.state == .connected }.map(\.peerId))

        lock.lock()
        let connected = now.subtracting(connectedPeers)
        let disconnected = connectedPeers.subtracting(now)
        connectedPeers = now
        lock.unlock()

        for id in connected {
            publisher.onPeerConnected(id)
        }
        for id in disconnected {
            publisher.onPeerDisconnected(id)
            receiver.onPeerDisconnected(id)
        }
    }
}
