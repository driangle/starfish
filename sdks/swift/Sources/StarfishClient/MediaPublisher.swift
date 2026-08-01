import Foundation

// Outbound side of the media plane (spec §18). Mirrors the Go SDK's
// mediaPublisher. It owns local publications, resolves declarative scope → target
// peers, attaches tracks per peer, sends the `media.map` track↔topic tag, and
// re-applies publications as session membership changes. Scope resolution is
// declarative, leaving room for a future SFU topology strategy (RFC 0001 §9).

/// Mutable bookkeeping for one shared track. Guarded by the publisher's lock.
final class PublicationState: @unchecked Sendable {
    let id: String
    var track: MediaTrack
    let scope: ResolvedScope
    var enabled: Bool

    /// peerId → the RTP sender returned by addTrack, so the track can be
    /// replaced/removed per peer.
    var senders: [String: RTPSender] = [:]
    /// peerId → the track id advertised in `media.map` for that peer. Captured at
    /// addTrack time and kept stable across replaceTrack.
    var senderTrackIds: [String: String] = [:]

    init(id: String, track: MediaTrack, scope: ResolvedScope, enabled: Bool) {
        self.id = id
        self.track = track
        self.scope = scope
        self.enabled = enabled
    }
}

final class MediaPublisher: @unchecked Sendable {
    private let rtc: RTCManager
    private let session: @Sendable () -> String?
    private let clientId: @Sendable () -> String?
    private let idGen: FrameIDGenerator
    private let registrar: MediaTopicRegistrar

    private let lock = NSLock()
    private var publications: [String: PublicationState] = [:]
    private var topicSubscribers: [String: Set<String>] = [:]

    init(
        rtc: RTCManager,
        session: @escaping @Sendable () -> String?,
        clientId: @escaping @Sendable () -> String?,
        idGen: FrameIDGenerator,
        sendFrame: @escaping @Sendable (StarfishFrame) throws -> Void
    ) {
        self.rtc = rtc
        self.session = session
        self.clientId = clientId
        self.idGen = idGen
        self.registrar = MediaTopicRegistrar(idGen: idGen, session: session, sendFrame: sendFrame)
    }

    func share(track: MediaTrack, scope: ResolvedScope) -> Publication {
        let st = PublicationState(id: idGen.nextId(prefix: "pub"), track: track, scope: scope, enabled: true)

        lock.lock()
        publications[st.id] = st
        // Register publisher interest so the server delivers the topic/peers map
        // even though we don't subscribe to our own topic (§17.2 / §18.3).
        if scope.kind == .topic, !scope.topic.isEmpty {
            registrar.add(scope.topic)
        }
        for peerId in resolveTargets(scope) {
            applyToPeer(st, peerId: peerId)
        }
        // Audience peers not yet connected: open a pc best-effort; the churn
        // handler adds the track once the connection is established.
        var pending: [String] = []
        if scope.kind == .audience {
            for peerId in scope.to where !rtc.hasPeer(peerId) {
                pending.append(peerId)
            }
        }
        lock.unlock()

        for peerId in pending {
            try? rtc.connect(peerId: peerId)
        }

        return Publication(publisher: self, state: st)
    }

    /// Reconciles topic publications when a topic's subscriber set changes
    /// (topic/peers).
    func setTopicSubscribers(_ topic: String, _ subscribers: [String]) {
        lock.lock()
        defer { lock.unlock() }
        topicSubscribers[topic] = Set(subscribers)
        for st in publications.values where st.scope.kind == .topic && st.scope.topic == topic {
            reconcile(st)
        }
    }

    /// Adds any session/audience-scoped tracks to a newly connected peer.
    func onPeerConnected(_ peerId: String) {
        lock.lock()
        defer { lock.unlock() }
        for st in publications.values {
            if st.senders[peerId] != nil { continue }
            if targets(st.scope, peerId: peerId) {
                applyToPeer(st, peerId: peerId)
            }
        }
    }

    /// Drops per-peer sender bookkeeping for a departed peer.
    func onPeerDisconnected(_ peerId: String) {
        lock.lock()
        defer { lock.unlock() }
        for st in publications.values {
            st.senders.removeValue(forKey: peerId)
            st.senderTrackIds.removeValue(forKey: peerId)
        }
    }

    // MARK: - Publication operations

    func setEnabled(_ st: PublicationState, _ enabled: Bool) {
        lock.lock()
        defer { lock.unlock() }
        st.enabled = enabled
        for sender in st.senders.values {
            try? sender.replaceTrack(enabled ? st.track : nil)
        }
    }

    func replaceTrack(_ st: PublicationState, _ track: MediaTrack) throws {
        lock.lock()
        defer { lock.unlock() }
        st.track = track
        if !st.enabled { return } // muted: unmute applies the new track
        for sender in st.senders.values {
            try sender.replaceTrack(track)
        }
    }

    func unshare(_ st: PublicationState) {
        lock.lock()
        for peerId in Array(st.senders.keys) {
            removeFromPeer(st, peerId: peerId)
        }
        publications.removeValue(forKey: st.id)
        // Withdraw publisher interest once the last publication on the topic
        // stops, and drop the now-irrelevant cached subscriber set (§17.2).
        if st.scope.kind == .topic, !st.scope.topic.isEmpty {
            if registrar.remove(st.scope.topic) {
                topicSubscribers.removeValue(forKey: st.scope.topic)
            }
        }
        lock.unlock()

        (st.track as? MediaTrackStoppable)?.stop()
    }

    // MARK: - Internals (caller holds `lock` unless noted)

    /// Reports whether `peerId` is currently a target of `scope`.
    private func targets(_ scope: ResolvedScope, peerId: String) -> Bool {
        switch scope.kind {
        case .session:
            return rtc.isPeerConnected(peerId)
        case .audience:
            return scope.to.contains(peerId) && rtc.isPeerConnected(peerId)
        case .topic:
            return (topicSubscribers[scope.topic]?.contains(peerId) ?? false) && rtc.isPeerConnected(peerId)
        }
    }

    private func resolveTargets(_ scope: ResolvedScope) -> [String] {
        switch scope.kind {
        case .session:
            return rtc.getConnectedPeerIds()
        case .audience:
            return scope.to.filter { rtc.isPeerConnected($0) }
        case .topic:
            return (topicSubscribers[scope.topic] ?? []).filter { rtc.isPeerConnected($0) }
        }
    }

    private func reconcile(_ st: PublicationState) {
        let desired = Set(resolveTargets(st.scope))
        for id in desired where st.senders[id] == nil {
            applyToPeer(st, peerId: id)
        }
        for id in Array(st.senders.keys) where !desired.contains(id) {
            removeFromPeer(st, peerId: id)
        }
    }

    private func applyToPeer(_ st: PublicationState, peerId: String) {
        if st.senders[peerId] != nil { return }
        guard let sender = rtc.addTrackToPeer(peerId: peerId, track: st.track) else { return }
        st.senders[peerId] = sender
        st.senderTrackIds[peerId] = st.track.id
        if !st.enabled { try? sender.replaceTrack(nil) }
        sendMediaMap(peerId: peerId)
        rtc.renegotiate(peerId: peerId)
    }

    private func removeFromPeer(_ st: PublicationState, peerId: String) {
        guard let sender = st.senders[peerId] else { return }
        st.senders.removeValue(forKey: peerId)
        st.senderTrackIds.removeValue(forKey: peerId)
        rtc.removeTrackFromPeer(peerId: peerId, sender: sender)
        sendMediaMap(peerId: peerId)
        rtc.renegotiate(peerId: peerId)
    }

    /// Sends the current track↔topic map for everything shared with `peerId` over
    /// the control channel (spec §18.4). Caller holds `lock`.
    private func sendMediaMap(peerId: String) {
        guard let sessionName = session() else { return }
        var tracks: [[String: Any]] = []
        for st in publications.values {
            guard let trackId = st.senderTrackIds[peerId] else { continue }
            let topic: Any = st.scope.kind == .topic ? st.scope.topic : NSNull()
            tracks.append(["trackId": trackId, "topic": topic])
        }

        let frame = StarfishFrame(
            header: StarfishHeader(
                version: 1,
                id: idGen.nextId(prefix: "media"),
                resource: "media",
                method: "map",
                kind: .event,
                session: sessionName,
                from: clientId(),
                to: .single(peerId)
            ),
            payload: ["tracks": AnyCodable(tracks)]
        )
        // Control channel may not be open yet; the map re-sends on the next track change.
        try? rtc.sendToPeer(peerId: peerId, channel: RTCChannel.control, frame: frame)
    }
}

/// A local track that can release its capture resources when unshared. The
/// backend adapter's track conforms; `Publication.stop()` invokes it.
public protocol MediaTrackStoppable {
    func stop()
}
