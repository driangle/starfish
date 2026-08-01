import Foundation

/// Owns peer connections, drives signaling, and routes data-channel traffic.
/// Created only when RTC is enabled. Mirrors the Go SDK's rtcManager (rtc.go).
///
/// The signaling state machine lives in `RTCSignaling.swift` and the
/// peer-connection wiring in `RTCPeerConnection.swift`; both are extensions of
/// this class.
final class RTCManager: @unchecked Sendable {
    private let lock = NSLock()
    private var peers: [String: PeerEntry] = [:]
    private var serverICEServers: [ICEServer] = []

    let opts: RTCOptions
    let idGen: FrameIDGenerator
    private let session: @Sendable () -> String?
    private let sendFrame: @Sendable (StarfishFrame) throws -> Void

    /// Receives frames delivered over data channels. Set by the client to
    /// re-enter the normal frame dispatch path.
    var onFrame: (@Sendable (StarfishFrame) -> Void)?

    /// Receives inbound media tracks (spec §18.4). Set by the media plane to
    /// surface remote tracks as `RemoteStream`s.
    var onRemoteTrack: (@Sendable (_ peerId: String, _ track: RemoteMediaTrack) -> Void)?

    private let handlersLock = NSLock()
    private var peersHandlers: [UUID: @Sendable ([RTCPeerInfo]) -> Void] = [:]

    init(
        idGen: FrameIDGenerator,
        session: @escaping @Sendable () -> String?,
        options: RTCOptions,
        sendFrame: @escaping @Sendable (StarfishFrame) throws -> Void
    ) {
        self.idGen = idGen
        self.session = session
        self.opts = options
        self.sendFrame = sendFrame
    }

    /// The current session name, or nil when not in a session.
    func currentSession() -> String? { session() }

    // MARK: - Connection lifecycle

    /// Establishes an RTC connection to `peerId` as the impolite initiator.
    func connect(peerId: String, channels: [String] = []) throws {
        guard let sessionName = session() else {
            throw StarfishError(code: .noSession, message: "Cannot establish an RTC connection without joining a session")
        }
        let channels = channels.isEmpty ? defaultRTCChannels : channels
        if hasPeer(peerId) { return }

        let entry = try newPeerConnection(peerId: peerId, isInitiator: true, channels: channels)
        updatePeers()

        sendSignal(method: "connect", kind: .request, to: peerId, payload: ["channels": AnyCodable(channels)])

        entry.lock.lock()
        let pc = entry.pc
        for name in channels {
            guard let cfg = rtcChannelConfigs[name] else { continue }
            guard let dc = try? pc.createDataChannel(label: cfg.label, options: cfg.options) else { continue }
            entry.channels[cfg.label] = dc
            setupDataChannel(peerId: peerId, entry: entry, dc: dc)
        }

        let sdp: String
        do {
            let offer = try pc.createOffer()
            try pc.setLocalDescription(offer)
            sdp = pc.localDescription()?.sdp ?? offer.sdp
        } catch {
            entry.lock.unlock()
            throw error
        }
        entry.lock.unlock()

        updatePeers()
        sendSignal(method: "offer", kind: .event, to: peerId, payload: ["sdp": AnyCodable(sdp)])
        _ = sessionName
    }

    /// Tears down the RTC connection to `peerId` and notifies the peer.
    func disconnect(peerId: String) {
        guard let entry = getPeer(peerId) else { return }
        removePeer(peerId)
        sendSignal(method: "disconnected", kind: .event, to: peerId, payload: ["reason": AnyCodable("local_close")])
        entry.pc.close()
        updatePeers()
    }

    /// Tears down every peer connection without notifying peers. Used on
    /// WebSocket disconnect, where RTC connections are always invalidated.
    func closeAll() {
        lock.lock()
        let entries = Array(peers.values)
        peers = [:]
        lock.unlock()
        for entry in entries {
            entry.pc.close()
        }
        updatePeers()
    }

    // MARK: - Sending

    /// Wraps a payload in a message frame and delivers it over a data channel.
    func send(peerId: String, channel: String, payload: [String: AnyCodable]) throws {
        let frame = StarfishFrame(
            header: StarfishHeader(
                version: 1,
                id: idGen.nextId(prefix: "rtc"),
                resource: "message",
                method: "send",
                kind: .request,
                timestamp: Int(Date().timeIntervalSince1970 * 1000),
                session: session(),
                to: .single(peerId)
            ),
            payload: payload
        )
        try sendToPeer(peerId: peerId, channel: channel, frame: frame)
    }

    /// Delivers a full frame over a peer's data channel, enforcing the channel
    /// size limit.
    func sendToPeer(peerId: String, channel: String, frame: StarfishFrame) throws {
        guard let entry = getPeer(peerId) else {
            throw StarfishError(code: .rtcNoPeer, message: "No RTC connection to peer: \(peerId)")
        }
        entry.lock.lock()
        let dc = entry.channels[channel]
        entry.lock.unlock()
        guard let dc = dc, dc.readyState == "open" else {
            throw StarfishError(code: .rtcChannelNotOpen, message: "RTC channel \(channel) not open for peer: \(peerId)")
        }

        let json = try encodeFrame(frame)
        let limit = rtcChannelSizeLimits[channel] ?? Limits.maxRTCControlSize
        try validatePayloadSize(json, limit: limit, label: "RTC \(channel)")
        try dc.send(Data(json.utf8))
    }

    // MARK: - Accessors

    func getPeerState(_ peerId: String) -> RTCPeerState? {
        guard let entry = getPeer(peerId) else { return nil }
        entry.lock.lock()
        defer { entry.lock.unlock() }
        return entry.state
    }

    func isPeerConnected(_ peerId: String) -> Bool {
        getPeerState(peerId) == .connected
    }

    func getConnectedPeerIds() -> [String] {
        let entries = peerEntries()
        var ids: [String] = []
        for (id, entry) in entries {
            entry.lock.lock()
            let connected = entry.state == .connected
            entry.lock.unlock()
            if connected { ids.append(id) }
        }
        return ids.sorted()
    }

    /// Returns the underlying peer connection for a peer, or nil. Escape hatch
    /// for advanced use not covered by the SDK surface.
    func getPeerConnection(_ peerId: String) -> PeerConnectionLike? {
        getPeer(peerId)?.pc
    }

    /// A snapshot of all peer connections.
    func rtcPeers() -> [RTCPeerInfo] {
        snapshot()
    }

    /// Registers a handler invoked whenever the peer set or a peer's state
    /// changes. Returns an unsubscribe closure.
    @discardableResult
    func onPeersChange(_ handler: @escaping @Sendable ([RTCPeerInfo]) -> Void) -> Unsubscribe {
        let id = UUID()
        handlersLock.lock()
        peersHandlers[id] = handler
        handlersLock.unlock()
        return { [weak self] in
            self?.handlersLock.lock()
            self?.peersHandlers.removeValue(forKey: id)
            self?.handlersLock.unlock()
        }
    }

    /// Records server-provided ICE configuration from the welcome.
    func setICEServers(_ servers: [ICEServer]) {
        lock.lock()
        serverICEServers = servers
        lock.unlock()
    }

    /// Prefers server-provided ICE config and falls back to client-configured
    /// servers.
    func resolveICEServers() -> [ICEServer] {
        lock.lock()
        defer { lock.unlock() }
        return serverICEServers.isEmpty ? opts.iceServers : serverICEServers
    }

    // MARK: - Emit signaling

    /// Emits an `rtc/*` signaling frame over the WebSocket to a peer.
    func sendSignal(method: String, kind: FrameKind, to: String, payload: [String: AnyCodable]?) {
        let frame = StarfishFrame(
            header: StarfishHeader(
                version: 1,
                id: idGen.nextId(prefix: "rtc"),
                resource: "rtc",
                method: method,
                kind: kind,
                session: session(),
                to: .single(to)
            ),
            payload: payload
        )
        try? sendFrame(frame)
    }

    // MARK: - Peer map helpers

    func getPeer(_ id: String) -> PeerEntry? {
        lock.lock()
        defer { lock.unlock() }
        return peers[id]
    }

    func putPeer(_ id: String, _ entry: PeerEntry) {
        lock.lock()
        peers[id] = entry
        lock.unlock()
    }

    func removePeer(_ id: String) {
        lock.lock()
        peers.removeValue(forKey: id)
        lock.unlock()
    }

    func hasPeer(_ id: String) -> Bool {
        getPeer(id) != nil
    }

    private func peerEntries() -> [String: PeerEntry] {
        lock.lock()
        defer { lock.unlock() }
        return peers
    }

    private func snapshot() -> [RTCPeerInfo] {
        let entries = peerEntries()
        var infos: [RTCPeerInfo] = []
        for (id, entry) in entries {
            entry.lock.lock()
            let channels = entry.channels.keys.sorted()
            let state = entry.state
            entry.lock.unlock()
            infos.append(RTCPeerInfo(peerId: id, state: state, channels: channels))
        }
        return infos.sorted { $0.peerId < $1.peerId }
    }

    /// Notifies peer-change handlers with a fresh snapshot.
    func updatePeers() {
        let infos = snapshot()
        handlersLock.lock()
        let handlers = Array(peersHandlers.values)
        handlersLock.unlock()
        for handler in handlers {
            handler(infos)
        }
    }
}

// MARK: - RTCState composition

/// Combines an `RTCManager`'s peer knowledge with a caller-provided topic-peers
/// resolver (topics knows its subscription map; messaging does not). Conforms to
/// the `RTCState` protocol consumed by `selectTransport`.
struct ComposedRTCState: RTCState {
    let manager: RTCManager
    let topicPeers: (String) -> [String]

    func isPeerConnected(_ peerId: String) -> Bool { manager.isPeerConnected(peerId) }
    func getConnectedPeerIds() -> [String] { manager.getConnectedPeerIds() }
    func getTopicPeers(_ topic: String) -> [String] { topicPeers(topic) }
}
