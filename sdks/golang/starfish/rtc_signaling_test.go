package starfish

import "testing"

func TestHandleConnectCreatesPoliteAnswerer(t *testing.T) {
	m, _, created := newTestRTCManager("test-session")

	m.handleSignal(rtcEvent("connect", "peer-a", map[string]any{
		"channels": []any{"control", "stream"},
	}))

	entry := m.getPeer("peer-a")
	if entry == nil {
		t.Fatalf("answerer entry not created")
	}
	if entry.isInitiator || !entry.neg.polite {
		t.Fatalf("answerer must be polite and not initiator")
	}
	if len(*created) != 1 {
		t.Fatalf("expected one peer connection")
	}
}

func TestHandleOfferProducesAnswer(t *testing.T) {
	m, sender, _ := newTestRTCManager("test-session")

	m.handleSignal(rtcEvent("offer", "peer-a", map[string]any{"sdp": "remote-offer-sdp"}))

	answers := sender.byMethod("rtc", "answer")
	if len(answers) != 1 {
		t.Fatalf("expected one rtc/answer, got %d", len(answers))
	}
	if answers[0].Header.To.Single != "peer-a" {
		t.Fatalf("answer must target peer-a, got %q", answers[0].Header.To.Single)
	}
	if sdp, _ := answers[0].Payload["sdp"].(string); sdp != "mock-answer-sdp" {
		t.Fatalf("unexpected answer sdp: %q", sdp)
	}
}

func TestHandleOfferGlareImpoliteIgnores(t *testing.T) {
	m, sender, _ := newTestRTCManager("test-session")
	// Impolite initiator mid-negotiation (not stable).
	entry, _ := m.newPeerConnection("peer-a", true, defaultChannels)
	pc := entry.pc.(*fakePeerConnection)
	pc.signalingState = "have-local-offer"

	m.handleSignal(rtcEvent("offer", "peer-a", map[string]any{"sdp": "remote-offer-sdp"}))

	if !entry.neg.ignoreOffer {
		t.Fatalf("impolite peer should ignore a colliding offer")
	}
	if len(sender.byMethod("rtc", "answer")) != 0 {
		t.Fatalf("impolite peer must not answer a colliding offer")
	}
}

func TestHandleOfferGlarePoliteRollsBack(t *testing.T) {
	m, sender, _ := newTestRTCManager("test-session")
	// Polite answerer that happens to be mid-offer (collision).
	entry, _ := m.newPeerConnection("peer-a", false, defaultChannels)
	pc := entry.pc.(*fakePeerConnection)
	pc.signalingState = "have-local-offer"

	m.handleSignal(rtcEvent("offer", "peer-a", map[string]any{"sdp": "remote-offer-sdp"}))

	if entry.neg.ignoreOffer {
		t.Fatalf("polite peer must not ignore the offer")
	}
	if len(pc.localDescs) == 0 || pc.localDescs[0].Type != "rollback" {
		t.Fatalf("polite peer should roll back its local description first: %+v", pc.localDescs)
	}
	if len(sender.byMethod("rtc", "answer")) != 1 {
		t.Fatalf("polite peer should still answer")
	}
}

func TestHandleAnswerSetsRemoteDescription(t *testing.T) {
	m, _, _ := newTestRTCManager("test-session")
	entry, _ := m.newPeerConnection("peer-a", true, defaultChannels)
	pc := entry.pc.(*fakePeerConnection)

	m.handleSignal(rtcEvent("answer", "peer-a", map[string]any{"sdp": "remote-answer-sdp"}))

	if len(pc.remoteDescs) != 1 || pc.remoteDescs[0].Type != "answer" {
		t.Fatalf("answer should set remote description: %+v", pc.remoteDescs)
	}
	if !entry.remoteSet {
		t.Fatalf("remoteSet should be true after answer")
	}
}

func TestHandleIceBuffersUntilRemoteDescription(t *testing.T) {
	m, _, _ := newTestRTCManager("test-session")
	entry, _ := m.newPeerConnection("peer-a", true, defaultChannels)
	pc := entry.pc.(*fakePeerConnection)

	// ICE arrives before the answer: it must be buffered, not applied.
	m.handleSignal(rtcEvent("ice", "peer-a", map[string]any{
		"candidate": map[string]any{"candidate": "candidate:1 ..."},
	}))
	if len(pc.iceCandidates) != 0 {
		t.Fatalf("candidate should be buffered before remote description")
	}
	if len(entry.pendingCandidates) != 1 {
		t.Fatalf("expected one buffered candidate")
	}

	// Answer flushes the buffer.
	m.handleSignal(rtcEvent("answer", "peer-a", map[string]any{"sdp": "remote-answer-sdp"}))
	if len(pc.iceCandidates) != 1 {
		t.Fatalf("buffered candidate should be applied after answer")
	}
}

func TestHandleIceAppliesWhenRemoteSet(t *testing.T) {
	m, _, _ := newTestRTCManager("test-session")
	entry, _ := m.newPeerConnection("peer-a", true, defaultChannels)
	pc := entry.pc.(*fakePeerConnection)
	entry.remoteSet = true

	m.handleSignal(rtcEvent("ice", "peer-a", map[string]any{
		"candidate": map[string]any{"candidate": "candidate:2 ..."},
	}))

	if len(pc.iceCandidates) != 1 {
		t.Fatalf("candidate should be applied directly when remote is set")
	}
}

func TestHandleConnectedMarksPeer(t *testing.T) {
	m, _, _ := newTestRTCManager("test-session")
	m.newPeerConnection("peer-a", true, defaultChannels)

	m.handleSignal(rtcEvent("connected", "peer-a", nil))

	if !m.isPeerConnected("peer-a") {
		t.Fatalf("peer should be connected after rtc/connected")
	}
}

func TestHandleDisconnectedRemovesPeer(t *testing.T) {
	m, _, created := newTestRTCManager("test-session")
	m.newPeerConnection("peer-a", true, defaultChannels)

	m.handleSignal(rtcEvent("disconnected", "peer-a", map[string]any{"reason": "ice_failed"}))

	if m.hasPeer("peer-a") {
		t.Fatalf("peer should be removed after rtc/disconnected")
	}
	if !(*created)[0].closed {
		t.Fatalf("peer connection should be closed")
	}
}

func TestHandleSignalMissingFromIsNoop(t *testing.T) {
	m, _, created := newTestRTCManager("test-session")
	m.handleSignal(rtcEvent("offer", "", map[string]any{"sdp": "x"}))
	if len(*created) != 0 {
		t.Fatalf("frame without from must be ignored")
	}
}
