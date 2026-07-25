package starfish

import (
	"strings"
	"testing"
)

func TestChannelConfigs(t *testing.T) {
	control := channelConfigs["control"]
	if control.label != "starfish.control" || control.init.Ordered == nil || !*control.init.Ordered {
		t.Fatalf("control channel config wrong: %+v", control)
	}
	if control.init.MaxRetransmits != nil {
		t.Fatalf("control channel must not set MaxRetransmits")
	}

	stream := channelConfigs["stream"]
	if stream.label != "starfish.stream" || stream.init.Ordered == nil || *stream.init.Ordered {
		t.Fatalf("stream channel must be unordered: %+v", stream)
	}
	if stream.init.MaxRetransmits == nil || *stream.init.MaxRetransmits != 0 {
		t.Fatalf("stream channel must set MaxRetransmits=0: %+v", stream)
	}

	state := channelConfigs["state"]
	if state.label != "starfish.state" || state.init.Ordered == nil || !*state.init.Ordered {
		t.Fatalf("state channel config wrong: %+v", state)
	}
}

func TestChannelSizeLimits(t *testing.T) {
	if channelSizeLimits["starfish.control"] != 64*1024 {
		t.Fatalf("control limit should be 64 KiB")
	}
	if channelSizeLimits["starfish.state"] != 64*1024 {
		t.Fatalf("state limit should be 64 KiB")
	}
	if channelSizeLimits["starfish.stream"] != 16*1024 {
		t.Fatalf("stream limit should be 16 KiB")
	}
}

func TestNewPeerConnectionUsesICEServers(t *testing.T) {
	m, _, created := newTestRTCManager("test-session")
	m.setICEServers([]ICEServer{{URLs: []string{"stun:example.com:3478"}}})

	if _, err := m.newPeerConnection("peer-1", true, defaultChannels); err != nil {
		t.Fatalf("newPeerConnection: %v", err)
	}
	if len(*created) != 1 {
		t.Fatalf("expected 1 peer connection, got %d", len(*created))
	}
	pc := (*created)[0]
	if len(pc.iceServers) != 1 || pc.iceServers[0].URLs[0] != "stun:example.com:3478" {
		t.Fatalf("ICE servers not passed to factory: %+v", pc.iceServers)
	}
}

func TestConnectionStateConnectedMarksAndEmits(t *testing.T) {
	m, sender, created := newTestRTCManager("test-session")
	if _, err := m.newPeerConnection("peer-1", true, defaultChannels); err != nil {
		t.Fatal(err)
	}
	pc := (*created)[0]

	pc.triggerState("connected")

	if !m.isPeerConnected("peer-1") {
		t.Fatalf("peer should be connected")
	}
	if len(sender.byMethod("rtc", "connected")) != 1 {
		t.Fatalf("expected one rtc/connected event")
	}
}

func TestConnectionStateFailedEmitsAndRemoves(t *testing.T) {
	m, sender, created := newTestRTCManager("test-session")
	if _, err := m.newPeerConnection("peer-1", true, defaultChannels); err != nil {
		t.Fatal(err)
	}
	pc := (*created)[0]

	pc.triggerState("failed")

	if m.hasPeer("peer-1") {
		t.Fatalf("failed peer should be removed")
	}
	disc := sender.byMethod("rtc", "disconnected")
	if len(disc) != 1 {
		t.Fatalf("expected one rtc/disconnected event")
	}
	if reason, _ := disc[0].Payload["reason"].(string); reason != "ice_failed" {
		t.Fatalf("expected reason ice_failed, got %q", reason)
	}
	if !pc.closed {
		t.Fatalf("peer connection should be closed")
	}
}

func TestConnectionStateClosedRemovesSilently(t *testing.T) {
	m, sender, created := newTestRTCManager("test-session")
	if _, err := m.newPeerConnection("peer-1", true, defaultChannels); err != nil {
		t.Fatal(err)
	}
	pc := (*created)[0]

	pc.triggerState("closed")

	if m.hasPeer("peer-1") {
		t.Fatalf("closed peer should be removed")
	}
	if len(sender.byMethod("rtc", "disconnected")) != 0 {
		t.Fatalf("closed state must not emit a disconnected event")
	}
}

func TestSetupDataChannelEmitsFrame(t *testing.T) {
	m, _, _ := newTestRTCManager("test-session")
	var got *Frame
	m.onFrame = func(f *Frame) { got = f }

	entry := &peerEntry{channels: map[string]dataChannelLike{}, state: RTCConnected}
	dc := newFakeDataChannel("starfish.control")
	m.setupDataChannel("peer-1", entry, dc)

	frame := &Frame{Header: Header{Resource: "message", Method: "send", From: "peer-1"}, Payload: map[string]any{"hi": true}}
	data, _ := MarshalFrame(frame)
	dc.triggerMessage(data)

	if got == nil {
		t.Fatalf("expected frame to be emitted")
	}
	if got.Header.Transport != string(TransportRTC) {
		t.Fatalf("inbound frame should be tagged transport=rtc, got %q", got.Header.Transport)
	}
}

func TestSetupDataChannelDropsOversize(t *testing.T) {
	m, _, _ := newTestRTCManager("test-session")
	emitted := 0
	m.onFrame = func(*Frame) { emitted++ }

	entry := &peerEntry{channels: map[string]dataChannelLike{}}
	dc := newFakeDataChannel("starfish.stream")
	m.setupDataChannel("peer-1", entry, dc)

	oversize := make([]byte, MaxRTCStreamSize+1)
	for i := range oversize {
		oversize[i] = 'a'
	}
	dc.triggerMessage(oversize)

	if emitted != 0 {
		t.Fatalf("oversize inbound frame should be dropped silently")
	}
}

func TestSetupDataChannelCloseRemovesChannel(t *testing.T) {
	m, _, _ := newTestRTCManager("test-session")
	entry := &peerEntry{channels: map[string]dataChannelLike{}}
	dc := newFakeDataChannel("starfish.control")
	entry.channels["starfish.control"] = dc
	m.setupDataChannel("peer-1", entry, dc)

	dc.triggerClose()

	entry.mu.Lock()
	_, present := entry.channels["starfish.control"]
	entry.mu.Unlock()
	if present {
		t.Fatalf("channel should be removed on close")
	}
}

func TestICECandidateEmitsSignal(t *testing.T) {
	m, sender, created := newTestRTCManager("test-session")
	if _, err := m.newPeerConnection("peer-1", true, defaultChannels); err != nil {
		t.Fatal(err)
	}
	pc := (*created)[0]

	mid := "0"
	pc.triggerICE(&ICECandidateInit{Candidate: "candidate:1 ...", SDPMid: &mid})

	ice := sender.byMethod("rtc", "ice")
	if len(ice) != 1 {
		t.Fatalf("expected one rtc/ice event, got %d", len(ice))
	}
	cand, ok := ice[0].Payload["candidate"].(map[string]any)
	if !ok || !strings.HasPrefix(cand["candidate"].(string), "candidate:") {
		t.Fatalf("ice payload malformed: %+v", ice[0].Payload)
	}
}

func TestICECandidateNilIgnored(t *testing.T) {
	m, sender, created := newTestRTCManager("test-session")
	if _, err := m.newPeerConnection("peer-1", true, defaultChannels); err != nil {
		t.Fatal(err)
	}
	(*created)[0].triggerICE(nil)
	if len(sender.byMethod("rtc", "ice")) != 0 {
		t.Fatalf("nil candidate must not emit a signal")
	}
}
