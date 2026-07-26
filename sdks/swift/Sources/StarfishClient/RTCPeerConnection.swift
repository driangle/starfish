import Foundation

// Peer-connection construction and callback wiring. Mirrors the Go SDK's
// rtc_peer_connection.go. Free of any concrete WebRTC dependency — it drives
// peer connections through the PeerConnectionLike / DataChannelLike seams.

extension RTCManager {
    /// Builds a peer connection, wires its lifecycle callbacks, and registers it
    /// in the peer map. The initiator creates data channels itself; the answerer
    /// adopts them via `onDataChannel`.
    func newPeerConnection(peerId: String, isInitiator: Bool, channels: [String]) throws -> PeerEntry {
        guard let factory = opts.factory else {
            throw StarfishError(
                code: .rtcNotEnabled,
                message: "No WebRTC backend configured; provide a factory in RTCOptions"
            )
        }
        let pc = try factory(resolveICEServers())
        let entry = PeerEntry(pc: pc, requestedChannels: channels, isInitiator: isInitiator)
        putPeer(peerId, entry)
        wirePeerConnection(peerId: peerId, entry: entry)
        return entry
    }

    /// Attaches ICE, data-channel, and connection-state callbacks.
    private func wirePeerConnection(peerId: String, entry: PeerEntry) {
        let pc = entry.pc

        pc.onICECandidate { [weak self] candidate in
            guard let self = self else { return }
            guard let candidate = candidate else { return } // end-of-candidates sentinel
            self.sendSignal(
                method: "ice",
                kind: .event,
                to: peerId,
                payload: ["candidate": candidateToPayload(candidate)]
            )
        }

        pc.onDataChannel { [weak self] dc in
            guard let self = self else { return }
            entry.lock.lock()
            entry.channels[dc.label] = dc
            entry.lock.unlock()
            self.setupDataChannel(peerId: peerId, entry: entry, dc: dc)
            self.updatePeers()
        }

        // Media plane (spec §18): surface inbound remote tracks and flush a
        // deferred renegotiation once signaling returns to "stable".
        pc.onTrack { [weak self] track in
            self?.onRemoteTrack?(peerId, track)
        }

        pc.onSignalingStateChange { [weak self] state in
            guard let self = self else { return }
            guard state == "stable" else { return }
            entry.lock.lock()
            let flush = entry.renegPending
            entry.renegPending = false
            entry.lock.unlock()
            if flush { self.renegotiate(peerId: peerId) }
        }

        pc.onConnectionStateChange { [weak self] state in
            guard let self = self else { return }
            switch state {
            case "connected":
                entry.lock.lock()
                entry.state = .connected
                entry.lock.unlock()
                self.updatePeers()
                self.sendSignal(method: "connected", kind: .event, to: peerId, payload: nil)
            case "failed":
                entry.lock.lock()
                entry.state = .failed
                entry.lock.unlock()
                self.updatePeers()
                self.sendSignal(method: "disconnected", kind: .event, to: peerId, payload: ["reason": AnyCodable("ice_failed")])
                pc.close()
                self.removePeer(peerId)
                self.updatePeers()
            case "disconnected", "closed":
                pc.close()
                self.removePeer(peerId)
                self.updatePeers()
            default:
                break
            }
        }
    }

    /// Wires inbound message handling and close cleanup for a channel. Oversize
    /// inbound frames are dropped silently (spec §26); every delivered frame is
    /// tagged `transport = .rtc` so topic receivers can validate it.
    func setupDataChannel(peerId: String, entry: PeerEntry, dc: DataChannelLike) {
        let label = dc.label

        dc.onOpen { [weak self] in
            self?.updatePeers()
        }

        dc.onMessage { [weak self] data in
            guard let self = self else { return }
            let limit = rtcChannelSizeLimits[label] ?? Limits.maxRTCControlSize
            if data.count > limit { return } // silently drop oversize frames
            guard let json = String(data: data, encoding: .utf8),
                  var frame = try? decodeFrame(json) else { return }
            frame.header.transport = .rtc
            self.onFrame?(frame)
        }

        dc.onClose { [weak self] in
            entry.lock.lock()
            entry.channels.removeValue(forKey: label)
            entry.lock.unlock()
            self?.updatePeers()
        }
    }
}

// MARK: - ICE candidate wire helpers

/// Serializes an ICE candidate into an `rtc/ice` payload value.
func candidateToPayload(_ candidate: ICECandidateInit) -> AnyCodable {
    var out: [String: Any] = ["candidate": candidate.candidate]
    if let mid = candidate.sdpMid { out["sdpMid"] = mid }
    if let index = candidate.sdpMLineIndex { out["sdpMLineIndex"] = Int(index) }
    return AnyCodable(out)
}

/// Parses server-provided ICE servers from a welcome `iceServers` value.
func parseICEServers(_ value: Any?) -> [ICEServer] {
    guard let array = value as? [Any] else { return [] }
    var servers: [ICEServer] = []
    for item in array {
        guard let dict = item as? [String: Any] else { continue }
        let urls: [String]
        if let list = dict["urls"] as? [String] {
            urls = list
        } else if let single = dict["urls"] as? String {
            urls = [single]
        } else {
            continue
        }
        servers.append(ICEServer(
            urls: urls,
            username: dict["username"] as? String,
            credential: dict["credential"] as? String
        ))
    }
    return servers
}

/// Extracts an ICE candidate from an `rtc/ice` payload.
func parseCandidate(_ payload: [String: AnyCodable]?) -> ICECandidateInit? {
    guard let obj = payload?["candidate"]?.value as? [String: Any] else { return nil }
    guard let candidate = obj["candidate"] as? String else { return nil }
    var result = ICECandidateInit(candidate: candidate)
    if let mid = obj["sdpMid"] as? String { result.sdpMid = mid }
    if let index = obj["sdpMLineIndex"] as? Int { result.sdpMLineIndex = UInt16(index) }
    return result
}
