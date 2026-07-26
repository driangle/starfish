import Foundation

// Media-plane hooks on the RTC manager (spec §18, RFC 0001). Mirrors the Go SDK's
// rtc.go renegotiate/addTrackToPeer/removeTrackFromPeer. Track add/remove drives
// perfect-negotiation renegotiation; the inbound side is surfaced through
// `onRemoteTrack` (wired in RTCPeerConnection.swift).

extension RTCManager {
    /// Runs the perfect-negotiation offer path for a peer after a media track
    /// add/remove (spec §18.3). The backend does not fire `onnegotiationneeded`,
    /// so the media plane calls this explicitly. If the connection is
    /// mid-negotiation the request is deferred (`renegPending`) and flushed on the
    /// next return to "stable" via the signaling-state handler. Glare on the
    /// resulting offer is handled by the existing inbound signaling handlers
    /// (impolite ignores, polite rolls back).
    func renegotiate(peerId: String) {
        guard currentSession() != nil, let entry = getPeer(peerId) else { return }

        entry.lock.lock()
        let pc = entry.pc
        if entry.neg.makingOffer || pc.signalingState != "stable" {
            entry.renegPending = true
            entry.lock.unlock()
            return
        }
        entry.neg.makingOffer = true
        let sdp: String
        do {
            let offer = try pc.createOffer()
            try pc.setLocalDescription(offer)
            sdp = pc.localDescription()?.sdp ?? offer.sdp
        } catch {
            entry.neg.makingOffer = false
            entry.lock.unlock()
            return
        }
        entry.neg.makingOffer = false
        entry.lock.unlock()

        sendSignal(method: "offer", kind: .event, to: peerId, payload: ["sdp": AnyCodable(sdp)])
    }

    /// Attaches a local track to a peer's connection and returns the RTP sender,
    /// or nil if there is no such peer.
    func addTrackToPeer(peerId: String, track: MediaTrack) -> RTPSender? {
        guard let entry = getPeer(peerId) else { return nil }
        entry.lock.lock()
        let pc = entry.pc
        entry.lock.unlock()
        return try? pc.addTrack(track)
    }

    /// Detaches an RTP sender from a peer's connection.
    func removeTrackFromPeer(peerId: String, sender: RTPSender) {
        guard let entry = getPeer(peerId) else { return }
        entry.lock.lock()
        let pc = entry.pc
        entry.lock.unlock()
        pc.removeTrack(sender)
    }
}
