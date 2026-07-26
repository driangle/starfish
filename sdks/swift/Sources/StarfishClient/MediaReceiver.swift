import Foundation

// Inbound side of the media plane (spec §18.4). Mirrors the Go SDK's
// mediaReceiver. It surfaces remote tracks as `RemoteStream(peerId, topic,
// track)`, tags them from the `media.map` control frame (which may arrive before
// or after the track — eventual consistency), and exposes a reactive snapshot
// (`remote$`), an async iterator (`streams()`), and event callbacks.
//
// Tracks are correlated by track id: the backend preserves the publisher's track
// id in the SDP msid, so the id observed on the inbound track matches the id the
// publisher advertised in `media.map`.

final class MediaReceiver: @unchecked Sendable {
    private let lock = NSLock()

    /// peerId → trackId → topic, from inbound `media.map`.
    private var trackTopics: [String: [String: String]] = [:]
    /// "peerId::trackId" → the surfaced stream.
    private var remote: [String: RemoteStream] = [:]

    private var streamHandlers: [UUID: @Sendable (RemoteStream) -> Void] = [:]
    private var endedHandlers: [UUID: @Sendable (RemoteStream) -> Void] = [:]

    /// Live iterators from `streams()`; each new stream is yielded to all of them.
    private var streamContinuations: [UUID: AsyncStream<RemoteStream>.Continuation] = [:]

    /// Reactive snapshot of all current inbound streams — the `media.remoteStreams`
    /// publisher (RFC 0001 §7).
    let remote$ = Observable<[RemoteStream]>([])

    private static func key(_ peerId: String, _ trackId: String) -> String { "\(peerId)::\(trackId)" }

    /// Surfaces a newly arrived inbound track, tagging it with any topic already
    /// known from `media.map`.
    func handleRemoteTrack(peerId: String, track: RemoteMediaTrack) {
        let key = Self.key(peerId, track.id)

        lock.lock()
        if remote[key] != nil {
            lock.unlock()
            return // already surfaced
        }
        let topic = trackTopics[peerId]?[track.id]
        let stream = RemoteStream(peerId: peerId, topic: (topic?.isEmpty ?? true) ? nil : topic, track: track)
        remote[key] = stream
        let handlers = Array(streamHandlers.values)
        let conts = Array(streamContinuations.values)
        let snapshot = Array(remote.values)
        lock.unlock()

        remote$.set(snapshot)
        for cont in conts { cont.yield(stream) }
        for handler in handlers { handler(stream) }
    }

    /// Applies a `media.map` control frame: record tags and retag any
    /// already-surfaced streams (§18.4).
    func handleMediaMap(_ frame: StarfishFrame) {
        guard let peerId = frame.header.from, !peerId.isEmpty else { return }
        let rawTracks = (frame.payloadValue("tracks") as? [Any]) ?? []

        lock.lock()
        var topics = trackTopics[peerId] ?? [:]
        var retagged: [RemoteStream] = []
        for raw in rawTracks {
            guard let entry = raw as? [String: Any],
                  let trackId = entry["trackId"] as? String, !trackId.isEmpty else { continue }
            let topic = (entry["topic"] as? String) ?? "" // absent/null → "" (session/audience)
            topics[trackId] = topic

            let key = Self.key(peerId, trackId)
            if let existing = remote[key], existing.topic != (topic.isEmpty ? nil : topic) {
                let retag = RemoteStream(peerId: peerId, topic: topic.isEmpty ? nil : topic, track: existing.track)
                remote[key] = retag
                retagged.append(retag)
            }
        }
        trackTopics[peerId] = topics
        let handlers = Array(streamHandlers.values)
        let snapshot = Array(remote.values)
        lock.unlock()

        if !retagged.isEmpty { remote$.set(snapshot) }
        // Re-emit retagged streams so subscribers observe the corrected topic.
        for stream in retagged {
            for handler in handlers { handler(stream) }
        }
    }

    /// Drops all of a departed peer's streams, emitting streamended.
    func onPeerDisconnected(_ peerId: String) {
        lock.lock()
        var ended: [RemoteStream] = []
        for (key, stream) in remote where stream.peerId == peerId {
            ended.append(stream)
            remote.removeValue(forKey: key)
        }
        trackTopics.removeValue(forKey: peerId)
        let handlers = Array(endedHandlers.values)
        let snapshot = Array(remote.values)
        lock.unlock()

        if !ended.isEmpty { remote$.set(snapshot) }
        for stream in ended {
            for handler in handlers { handler(stream) }
        }
    }

    /// A snapshot of all current inbound streams.
    func remoteStreams() -> [RemoteStream] {
        lock.lock()
        defer { lock.unlock() }
        return Array(remote.values)
    }

    /// An async stream yielding remote streams: those already known, then each new
    /// one as it arrives. Each call returns an independent stream.
    func streams() -> AsyncStream<RemoteStream> {
        AsyncStream { continuation in
            let id = UUID()
            lock.lock()
            let existing = Array(remote.values)
            streamContinuations[id] = continuation
            lock.unlock()
            for stream in existing { continuation.yield(stream) }
            continuation.onTermination = { [weak self] _ in
                guard let self = self else { return }
                self.lock.lock()
                self.streamContinuations.removeValue(forKey: id)
                self.lock.unlock()
            }
        }
    }

    /// Registers a handler for new inbound streams. Returns an unsubscribe.
    func onStream(_ handler: @escaping @Sendable (RemoteStream) -> Void) -> Unsubscribe {
        register(handler, in: \.streamHandlers)
    }

    /// Registers a handler for streams that end. Returns an unsubscribe.
    func onStreamEnded(_ handler: @escaping @Sendable (RemoteStream) -> Void) -> Unsubscribe {
        register(handler, in: \.endedHandlers)
    }

    private func register(
        _ handler: @escaping @Sendable (RemoteStream) -> Void,
        in keyPath: ReferenceWritableKeyPath<MediaReceiver, [UUID: @Sendable (RemoteStream) -> Void]>
    ) -> Unsubscribe {
        let id = UUID()
        lock.lock()
        self[keyPath: keyPath][id] = handler
        lock.unlock()
        return { [weak self] in
            guard let self = self else { return }
            self.lock.lock()
            self[keyPath: keyPath].removeValue(forKey: id)
            self.lock.unlock()
        }
    }
}
