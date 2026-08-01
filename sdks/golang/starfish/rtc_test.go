package starfish

import (
	"strings"
	"testing"
)

func TestConnectCreatesChannelsAndSignals(t *testing.T) {
	m, sender, created := newTestRTCManager("test-session")

	if err := m.connect("peer-a", nil); err != nil {
		t.Fatalf("connect: %v", err)
	}

	// connect request advertises the default channels.
	connects := sender.byMethod("rtc", "connect")
	if len(connects) != 1 {
		t.Fatalf("expected one rtc/connect request")
	}
	if connects[0].Header.Kind != "request" {
		t.Fatalf("connect must be a request, got %q", connects[0].Header.Kind)
	}
	chans, _ := connects[0].Payload["channels"].([]any)
	if len(chans) != 3 {
		t.Fatalf("expected 3 channels advertised, got %v", chans)
	}

	// offer event follows.
	offers := sender.byMethod("rtc", "offer")
	if len(offers) != 1 || offers[0].Header.Kind != "event" {
		t.Fatalf("expected one rtc/offer event")
	}
	if sdp, _ := offers[0].Payload["sdp"].(string); sdp != "mock-offer-sdp" {
		t.Fatalf("unexpected offer sdp: %q", sdp)
	}

	// three data channels were created with the standard labels.
	pc := (*created)[0]
	if len(pc.dataChannels) != 3 {
		t.Fatalf("expected 3 data channels, got %d", len(pc.dataChannels))
	}
	labels := map[string]bool{}
	for _, dc := range pc.dataChannels {
		labels[dc.label] = true
	}
	for _, want := range []string{"starfish.control", "starfish.stream", "starfish.state"} {
		if !labels[want] {
			t.Fatalf("missing channel %q", want)
		}
	}
}

func TestConnectCustomChannels(t *testing.T) {
	m, _, created := newTestRTCManager("test-session")
	if err := m.connect("peer-a", []string{"control"}); err != nil {
		t.Fatal(err)
	}
	if len((*created)[0].dataChannels) != 1 {
		t.Fatalf("expected 1 custom channel")
	}
}

func TestConnectRequiresSession(t *testing.T) {
	m, _, _ := newTestRTCManager("")
	if err := m.connect("peer-a", nil); err != ErrRTCNoSession {
		t.Fatalf("expected ErrRTCNoSession, got %v", err)
	}
}

func TestDisconnectClosesAndNotifies(t *testing.T) {
	m, sender, created := newTestRTCManager("test-session")
	m.connect("peer-a", nil)

	m.disconnect("peer-a")

	if m.hasPeer("peer-a") {
		t.Fatalf("peer should be removed after disconnect")
	}
	if !(*created)[0].closed {
		t.Fatalf("peer connection should be closed")
	}
	disc := sender.byMethod("rtc", "disconnected")
	if len(disc) != 1 {
		t.Fatalf("expected one rtc/disconnected event")
	}
	if reason, _ := disc[0].Payload["reason"].(string); reason != "local_close" {
		t.Fatalf("expected reason local_close, got %q", reason)
	}
}

func TestSendToPeerOverOpenChannel(t *testing.T) {
	m, _, created := newTestRTCManager("test-session")
	m.connect("peer-a", nil)

	if err := m.send("peer-a", RTCControlChannel, map[string]any{"hello": "world"}); err != nil {
		t.Fatalf("send: %v", err)
	}

	pc := (*created)[0]
	var control *fakeDataChannel
	for _, dc := range pc.dataChannels {
		if dc.label == "starfish.control" {
			control = dc
		}
	}
	if control == nil || len(control.sent) != 1 {
		t.Fatalf("frame should be sent over the control channel")
	}
}

func TestSendToPeerNoPeer(t *testing.T) {
	m, _, _ := newTestRTCManager("test-session")
	err := m.send("ghost", RTCControlChannel, map[string]any{})
	if err == nil || !strings.Contains(err.Error(), "no RTC connection") {
		t.Fatalf("expected no-peer error, got %v", err)
	}
}

func TestSendToPeerChannelNotOpen(t *testing.T) {
	m, _, created := newTestRTCManager("test-session")
	m.connect("peer-a", nil)
	for _, dc := range (*created)[0].dataChannels {
		dc.readyState = "connecting"
	}
	err := m.send("peer-a", RTCControlChannel, map[string]any{})
	if err == nil || !strings.Contains(err.Error(), "not open") {
		t.Fatalf("expected channel-not-open error, got %v", err)
	}
}

func TestSendToPeerEnforcesSizeLimit(t *testing.T) {
	m, _, _ := newTestRTCManager("test-session")
	m.connect("peer-a", nil)

	big := strings.Repeat("x", MaxRTCStreamSize+1000)
	err := m.send("peer-a", RTCStreamChannel, map[string]any{"blob": big})
	if err == nil || !strings.Contains(err.Error(), "size limit") {
		t.Fatalf("expected size-limit error on stream channel, got %v", err)
	}
}

func TestAccessors(t *testing.T) {
	m, _, created := newTestRTCManager("test-session")
	m.connect("peer-a", nil)

	if state, ok := m.getPeerState("peer-a"); !ok || state != RTCConnecting {
		t.Fatalf("expected connecting state, got %v ok=%v", state, ok)
	}
	if m.isPeerConnected("peer-a") {
		t.Fatalf("peer should not be connected yet")
	}

	(*created)[0].triggerState("connected")

	if !m.isPeerConnected("peer-a") {
		t.Fatalf("peer should be connected")
	}
	if ids := m.getConnectedPeerIDs(); len(ids) != 1 || ids[0] != "peer-a" {
		t.Fatalf("expected [peer-a], got %v", ids)
	}
	peers := m.rtcPeers()
	if len(peers) != 1 || peers[0].PeerID != "peer-a" || peers[0].State != RTCConnected {
		t.Fatalf("unexpected peers snapshot: %+v", peers)
	}
}

func TestOnPeersChangeFires(t *testing.T) {
	m, _, created := newTestRTCManager("test-session")
	var snapshots [][]RTCPeerInfo
	unsub := m.onPeersChange(func(p []RTCPeerInfo) {
		snapshots = append(snapshots, p)
	})

	m.connect("peer-a", nil)
	(*created)[0].triggerState("connected")

	if len(snapshots) == 0 {
		t.Fatalf("expected peers-change callbacks")
	}
	last := snapshots[len(snapshots)-1]
	if len(last) != 1 || last[0].State != RTCConnected {
		t.Fatalf("last snapshot should show connected peer: %+v", last)
	}

	unsub()
	before := len(snapshots)
	m.disconnect("peer-a")
	if len(snapshots) != before {
		t.Fatalf("callback should not fire after unsubscribe")
	}
}

func TestCloseAll(t *testing.T) {
	m, _, created := newTestRTCManager("test-session")
	m.connect("peer-a", nil)
	m.connect("peer-b", nil)

	m.closeAll()

	if m.hasPeer("peer-a") || m.hasPeer("peer-b") {
		t.Fatalf("all peers should be removed")
	}
	for _, pc := range *created {
		if !pc.closed {
			t.Fatalf("all peer connections should be closed")
		}
	}
}
