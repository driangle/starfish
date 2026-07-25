package starfish

import "testing"

// The media plane drives renegotiation explicitly (pion has no
// onnegotiationneeded). These tests cover the offer-when-stable, defer-when-busy,
// and flush-on-stable behavior of rtcManager.renegotiate (spec §18.3).

func TestRenegotiateSendsOfferWhenStable(t *testing.T) {
	m, sender, created := newTestRTCManager("s")
	m.connect("peer-a", nil)
	pc := (*created)[0]
	pc.triggerState("connected")
	pc.signalingState = "stable"

	offersBefore := len(sender.byMethod("rtc", "offer"))
	m.renegotiate("peer-a")

	if got := len(sender.byMethod("rtc", "offer")); got != offersBefore+1 {
		t.Fatalf("expected a renegotiation offer, got %d new", got-offersBefore)
	}
	entry := m.getPeer("peer-a")
	if entry.neg.makingOffer {
		t.Fatalf("makingOffer should be reset after the offer is sent")
	}
}

func TestRenegotiateDefersWhenNotStable(t *testing.T) {
	m, sender, created := newTestRTCManager("s")
	m.connect("peer-a", nil)
	pc := (*created)[0]
	// Simulate an in-flight local offer.
	pc.signalingState = "have-local-offer"

	offersBefore := len(sender.byMethod("rtc", "offer"))
	m.renegotiate("peer-a")

	if got := len(sender.byMethod("rtc", "offer")); got != offersBefore {
		t.Fatalf("renegotiation should be deferred while not stable")
	}
	if !m.getPeer("peer-a").renegPending {
		t.Fatalf("renegPending should be set when deferred")
	}
}

func TestRenegotiateFlushesOnReturnToStable(t *testing.T) {
	m, sender, created := newTestRTCManager("s")
	m.connect("peer-a", nil)
	pc := (*created)[0]
	pc.signalingState = "have-local-offer"

	m.renegotiate("peer-a") // defers
	offersBefore := len(sender.byMethod("rtc", "offer"))

	// Signaling returns to stable → the pending renegotiation flushes.
	pc.triggerSignaling("stable")

	if got := len(sender.byMethod("rtc", "offer")); got != offersBefore+1 {
		t.Fatalf("pending renegotiation should flush on return to stable, got %d new", got-offersBefore)
	}
	if m.getPeer("peer-a").renegPending {
		t.Fatalf("renegPending should be cleared after flush")
	}
}

func TestRenegotiateNoOpWithoutPeer(t *testing.T) {
	m, sender, _ := newTestRTCManager("s")
	m.renegotiate("ghost")
	if len(sender.byMethod("rtc", "offer")) != 0 {
		t.Fatalf("renegotiate on an unknown peer should be a no-op")
	}
}

func TestRenegotiateNoOpWithoutSession(t *testing.T) {
	m, sender, created := newTestRTCManager("s")
	m.connect("peer-a", nil)
	(*created)[0].signalingState = "stable"
	m.session = func() string { return "" } // left the session

	offersBefore := len(sender.byMethod("rtc", "offer"))
	m.renegotiate("peer-a")
	if got := len(sender.byMethod("rtc", "offer")); got != offersBefore {
		t.Fatalf("renegotiate without a session should be a no-op")
	}
}
