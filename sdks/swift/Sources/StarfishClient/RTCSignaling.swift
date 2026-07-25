import Foundation

// Inbound RTC signaling state machine (spec §14). Mirrors the Go SDK's
// rtc_signaling.go. Free of any WebRTC dependency: it drives peer connections
// through the PeerConnectionLike seam, so glare handling can be unit-tested with
// a fake peer connection.

extension RTCManager {
    /// Dispatches an inbound `rtc/*` frame to the matching handler.
    func handleSignal(_ frame: StarfishFrame) {
        switch frame.header.method {
        case "connect": handleConnect(frame)
        case "offer": handleOffer(frame)
        case "answer": handleAnswer(frame)
        case "ice": handleIce(frame)
        case "connected": handleConnected(frame)
        case "disconnected": handleDisconnected(frame)
        default: break
        }
    }

    /// Returns the peer entry for `peerId`, creating a polite answerer connection
    /// if none exists yet.
    private func ensureAnswererEntry(_ peerId: String, channels: [String]) -> PeerEntry? {
        if let entry = getPeer(peerId) { return entry }
        guard let entry = try? newPeerConnection(peerId: peerId, isInitiator: false, channels: channels) else {
            return nil
        }
        updatePeers()
        return entry
    }

    private func handleConnect(_ frame: StarfishFrame) {
        guard let peerId = frame.header.from, !peerId.isEmpty else { return }
        var channels = defaultRTCChannels
        if let raw = frame.payloadValue("channels") as? [Any] {
            let parsed = raw.compactMap { $0 as? String }
            if !parsed.isEmpty { channels = parsed }
        }
        _ = ensureAnswererEntry(peerId, channels: channels)
    }

    private func handleOffer(_ frame: StarfishFrame) {
        guard let peerId = frame.header.from, !peerId.isEmpty else { return }
        let sdp = frame.payloadString("sdp") ?? ""

        guard let entry = ensureAnswererEntry(peerId, channels: defaultRTCChannels) else { return }

        entry.lock.lock()
        let pc = entry.pc
        let readyForOffer = !entry.neg.makingOffer &&
            (pc.signalingState == "stable" || entry.neg.isSettingRemoteAnswerPending)
        let offerCollision = !readyForOffer
        entry.neg.ignoreOffer = !entry.neg.polite && offerCollision
        if entry.neg.ignoreOffer {
            entry.lock.unlock()
            return
        }
        if offerCollision {
            // Polite peer rolls back its own offer to accept the incoming one.
            try? pc.setLocalDescription(SessionDescription(type: "rollback", sdp: ""))
        }
        do {
            try pc.setRemoteDescription(SessionDescription(type: "offer", sdp: sdp))
        } catch {
            entry.lock.unlock()
            return
        }
        entry.remoteSet = true
        flushCandidates(entry)

        let answerSdp: String
        do {
            let answer = try pc.createAnswer()
            try pc.setLocalDescription(answer)
            answerSdp = pc.localDescription()?.sdp ?? answer.sdp
        } catch {
            entry.lock.unlock()
            return
        }
        entry.lock.unlock()

        sendSignal(method: "answer", kind: .event, to: peerId, payload: ["sdp": AnyCodable(answerSdp)])
    }

    private func handleAnswer(_ frame: StarfishFrame) {
        guard let peerId = frame.header.from, !peerId.isEmpty else { return }
        guard let entry = getPeer(peerId) else { return }
        let sdp = frame.payloadString("sdp") ?? ""

        entry.lock.lock()
        entry.neg.isSettingRemoteAnswerPending = true
        let applied = (try? entry.pc.setRemoteDescription(SessionDescription(type: "answer", sdp: sdp))) != nil
        entry.neg.isSettingRemoteAnswerPending = false
        if applied {
            entry.remoteSet = true
            flushCandidates(entry)
        }
        entry.lock.unlock()
    }

    private func handleIce(_ frame: StarfishFrame) {
        guard let peerId = frame.header.from, !peerId.isEmpty else { return }
        guard let entry = getPeer(peerId) else { return }
        guard let candidate = parseCandidate(frame.payload) else { return }

        entry.lock.lock()
        if !entry.remoteSet {
            // Buffer until the remote description is applied.
            entry.pendingCandidates.append(candidate)
            entry.lock.unlock()
            return
        }
        try? entry.pc.addICECandidate(candidate)
        entry.lock.unlock()
    }

    private func handleConnected(_ frame: StarfishFrame) {
        guard let peerId = frame.header.from, !peerId.isEmpty else { return }
        guard let entry = getPeer(peerId) else { return }
        entry.lock.lock()
        entry.state = .connected
        entry.lock.unlock()
        updatePeers()
    }

    private func handleDisconnected(_ frame: StarfishFrame) {
        guard let peerId = frame.header.from, !peerId.isEmpty else { return }
        guard let entry = getPeer(peerId) else { return }
        entry.pc.close()
        removePeer(peerId)
        updatePeers()
    }

    /// Applies any buffered ICE candidates. The caller must hold `entry.lock`.
    private func flushCandidates(_ entry: PeerEntry) {
        for candidate in entry.pendingCandidates {
            try? entry.pc.addICECandidate(candidate)
        }
        entry.pendingCandidates = []
    }
}
