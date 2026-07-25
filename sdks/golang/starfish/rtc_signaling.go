package starfish

// This file implements the inbound RTC signaling state machine (spec §14). It
// is free of any WebRTC dependency: it drives peer connections through the
// peerConnectionLike interface, so glare handling can be unit-tested with a
// fake peer connection.

// handleSignal dispatches an inbound rtc/* frame to the matching handler.
func (m *rtcManager) handleSignal(frame *Frame) {
	switch frame.Header.Method {
	case "connect":
		m.handleConnect(frame)
	case "offer":
		m.handleOffer(frame)
	case "answer":
		m.handleAnswer(frame)
	case "ice":
		m.handleIce(frame)
	case "connected":
		m.handleConnected(frame)
	case "disconnected":
		m.handleDisconnected(frame)
	}
}

// ensureAnswererEntry returns the peer entry for peerID, creating a polite
// answerer connection if none exists yet.
func (m *rtcManager) ensureAnswererEntry(peerID string, channels []string) *peerEntry {
	if entry := m.getPeer(peerID); entry != nil {
		return entry
	}
	entry, err := m.newPeerConnection(peerID, false, channels)
	if err != nil {
		return nil
	}
	m.updatePeers()
	return entry
}

func (m *rtcManager) handleConnect(frame *Frame) {
	peerID := frame.Header.From
	if peerID == "" {
		return
	}
	channels := defaultChannels
	if raw, ok := frame.Payload["channels"].([]any); ok {
		parsed := make([]string, 0, len(raw))
		for _, v := range raw {
			if s, ok := v.(string); ok {
				parsed = append(parsed, s)
			}
		}
		if len(parsed) > 0 {
			channels = parsed
		}
	}
	m.ensureAnswererEntry(peerID, channels)
}

func (m *rtcManager) handleOffer(frame *Frame) {
	peerID := frame.Header.From
	if peerID == "" {
		return
	}
	sdp, _ := frame.Payload["sdp"].(string)

	entry := m.ensureAnswererEntry(peerID, defaultChannels)
	if entry == nil {
		return
	}

	entry.mu.Lock()
	pc := entry.pc
	readyForOffer := !entry.neg.makingOffer &&
		(pc.SignalingState() == "stable" || entry.neg.isSettingRemoteAnswerPending)
	offerCollision := !readyForOffer
	entry.neg.ignoreOffer = !entry.neg.polite && offerCollision
	if entry.neg.ignoreOffer {
		entry.mu.Unlock()
		return
	}
	if offerCollision {
		// Polite peer rolls back its own offer to accept the incoming one.
		_ = pc.SetLocalDescription(SessionDescription{Type: "rollback"})
	}
	if err := pc.SetRemoteDescription(SessionDescription{Type: "offer", SDP: sdp}); err != nil {
		entry.mu.Unlock()
		return
	}
	entry.remoteSet = true
	m.flushCandidates(entry)

	answer, err := pc.CreateAnswer()
	if err != nil {
		entry.mu.Unlock()
		return
	}
	if err := pc.SetLocalDescription(answer); err != nil {
		entry.mu.Unlock()
		return
	}
	local := answer
	if l := pc.LocalDescription(); l != nil {
		local = *l
	}
	entry.mu.Unlock()

	m.sendSignal("answer", "event", peerID, map[string]any{"sdp": local.SDP})
}

func (m *rtcManager) handleAnswer(frame *Frame) {
	peerID := frame.Header.From
	if peerID == "" {
		return
	}
	entry := m.getPeer(peerID)
	if entry == nil {
		return
	}
	sdp, _ := frame.Payload["sdp"].(string)

	entry.mu.Lock()
	entry.neg.isSettingRemoteAnswerPending = true
	err := entry.pc.SetRemoteDescription(SessionDescription{Type: "answer", SDP: sdp})
	entry.neg.isSettingRemoteAnswerPending = false
	if err == nil {
		entry.remoteSet = true
		m.flushCandidates(entry)
	}
	entry.mu.Unlock()
}

func (m *rtcManager) handleIce(frame *Frame) {
	peerID := frame.Header.From
	if peerID == "" {
		return
	}
	entry := m.getPeer(peerID)
	if entry == nil {
		return
	}
	cand, ok := parseCandidate(frame.Payload)
	if !ok {
		return
	}

	entry.mu.Lock()
	if !entry.remoteSet {
		// Buffer until the remote description is applied.
		entry.pendingCandidates = append(entry.pendingCandidates, cand)
		entry.mu.Unlock()
		return
	}
	_ = entry.pc.AddICECandidate(cand)
	entry.mu.Unlock()
}

func (m *rtcManager) handleConnected(frame *Frame) {
	peerID := frame.Header.From
	if peerID == "" {
		return
	}
	entry := m.getPeer(peerID)
	if entry == nil {
		return
	}
	entry.mu.Lock()
	entry.state = RTCConnected
	entry.mu.Unlock()
	m.updatePeers()
}

func (m *rtcManager) handleDisconnected(frame *Frame) {
	peerID := frame.Header.From
	if peerID == "" {
		return
	}
	entry := m.getPeer(peerID)
	if entry == nil {
		return
	}
	entry.pc.Close()
	m.removePeer(peerID)
	m.updatePeers()
}

// flushCandidates applies any buffered ICE candidates. The caller must hold
// entry.mu.
func (m *rtcManager) flushCandidates(entry *peerEntry) {
	for _, cand := range entry.pendingCandidates {
		_ = entry.pc.AddICECandidate(cand)
	}
	entry.pendingCandidates = nil
}

// parseCandidate extracts an ICE candidate from an rtc/ice payload.
func parseCandidate(payload map[string]any) (ICECandidateInit, bool) {
	raw, ok := payload["candidate"]
	if !ok {
		return ICECandidateInit{}, false
	}
	obj, ok := raw.(map[string]any)
	if !ok {
		return ICECandidateInit{}, false
	}
	cand := ICECandidateInit{}
	if s, ok := obj["candidate"].(string); ok {
		cand.Candidate = s
	}
	if s, ok := obj["sdpMid"].(string); ok {
		cand.SDPMid = &s
	}
	if f, ok := obj["sdpMLineIndex"].(float64); ok {
		idx := uint16(f)
		cand.SDPMLineIndex = &idx
	}
	return cand, true
}
