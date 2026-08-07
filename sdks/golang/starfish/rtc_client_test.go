package starfish

import (
	"context"
	"testing"
)

func TestClientRTCDisabledSurface(t *testing.T) {
	c := NewClient(ClientOptions{})

	if err := c.RTC().Connect("peer-a"); err != ErrRTCNotEnabled {
		t.Fatalf("RTC().Connect should report RTC disabled, got %v", err)
	}
	if err := c.RTC().Disconnect("peer-a"); err != ErrRTCNotEnabled {
		t.Fatalf("RTC().Disconnect should report RTC disabled, got %v", err)
	}
	if err := c.RTC().Send("peer-a", RTCControlChannel, nil); err != ErrRTCNotEnabled {
		t.Fatalf("RTC().Send should report RTC disabled, got %v", err)
	}
	if c.RTC().Peers() != nil {
		t.Fatalf("RTC().Peers should be nil when disabled")
	}
	if c.RTC().IsPeerConnected("peer-a") {
		t.Fatalf("RTC().IsPeerConnected should be false when disabled")
	}
	if c.RTC().ConnectedPeers() != nil {
		t.Fatalf("RTC().ConnectedPeers should be nil when disabled")
	}
	// Unsubscribe is a no-op when disabled.
	c.RTC().OnPeersChange(func([]RTCPeerInfo) {})()
	if c.RTC().PeerConnection("peer-a") != nil {
		t.Fatalf("RTC().PeerConnection should be nil when disabled")
	}
}

func TestClientAddCapabilities(t *testing.T) {
	withRTC := NewClient(ClientOptions{RTC: &RTCOptions{}})
	frame := &Frame{Header: Header{}}
	withRTC.addCapabilities(frame)
	caps, _ := frame.Payload["capabilities"].(map[string]any)
	if rtc, _ := caps["rtc"].(bool); !rtc {
		t.Fatalf("rtc capability should be true when enabled")
	}

	noRTC := NewClient(ClientOptions{})
	frame2 := &Frame{Header: Header{}}
	noRTC.addCapabilities(frame2)
	caps2, _ := frame2.Payload["capabilities"].(map[string]any)
	if rtc, _ := caps2["rtc"].(bool); rtc {
		t.Fatalf("rtc capability should be false when disabled")
	}
}

func TestClientDispatchRTCFrameDropsUnauthorizedTopic(t *testing.T) {
	c := NewClient(ClientOptions{})
	c.topics.subscriptions["pose"] = true

	var delivered []string
	c.On(EventFilter{Resource: "topic", Method: "message"}, func(f *Frame) {
		delivered = append(delivered, f.Header.Topic)
	})

	// Subscribed topic is delivered.
	c.dispatchRTCFrame(&Frame{Header: Header{Resource: "topic", Method: "message", Topic: "pose"}})
	// Unsubscribed topic is dropped.
	c.dispatchRTCFrame(&Frame{Header: Header{Resource: "topic", Method: "message", Topic: "secret"}})

	if len(delivered) != 1 || delivered[0] != "pose" {
		t.Fatalf("only subscribed topic should be delivered, got %v", delivered)
	}
}

func TestClientDispatchRTCFrameDeliversDirectMessage(t *testing.T) {
	c := NewClient(ClientOptions{})
	var got int
	c.OnMessage(func(*Frame) { got++ })

	c.dispatchRTCFrame(&Frame{Header: Header{Resource: "message", Method: "message", From: "peer-a"}})
	if got != 1 {
		t.Fatalf("direct RTC message should be delivered, got %d", got)
	}
}

// connectedPeer builds an RTC manager with one connected peer and returns the
// manager plus the peer's created fake peer connection.
func connectedPeer(t *testing.T, peerID string) (*rtcManager, *fakePeerConnection) {
	t.Helper()
	m, _, created := newTestRTCManager("test-session")
	if err := m.connect(peerID, nil); err != nil {
		t.Fatalf("connect: %v", err)
	}
	pc := (*created)[0]
	pc.triggerState("connected")
	return m, pc
}

func channelByLabel(pc *fakePeerConnection, label string) *fakeDataChannel {
	for _, dc := range pc.dataChannels {
		if dc.label == label {
			return dc
		}
	}
	return nil
}

func TestMessagingRoutesDirectSendOverRTC(t *testing.T) {
	m, pc := connectedPeer(t, "peer-a")
	mgr := newMessagingManager(nil, &idGenerator{}, func() string { return "test-session" }, m)

	if err := mgr.send(context.Background(), "peer-a", map[string]any{"hi": true}, nil); err != nil {
		t.Fatalf("send: %v", err)
	}

	control := channelByLabel(pc, "starfish.control")
	if control == nil || len(control.sent) != 1 {
		t.Fatalf("direct send to connected peer should ride the control channel")
	}
}

func TestTopicPublishRoutesUnreliableOverRTC(t *testing.T) {
	m, pc := connectedPeer(t, "peer-a")
	tm := newTopicManager(nil, &idGenerator{}, func() string { return "test-session" }, m)
	tm.subscriptions["pose"] = true
	tm.handleFrame(&Frame{
		Header:  Header{Resource: "topic", Method: "peers", Topic: "pose"},
		Payload: map[string]any{"subscribers": []any{"peer-a"}},
	})

	err := tm.publish(context.Background(), "pose", map[string]any{"x": 1},
		&PublishOptions{Delivery: &DeliveryOptions{Reliability: "unreliable"}})
	if err != nil {
		t.Fatalf("publish: %v", err)
	}

	stream := channelByLabel(pc, "starfish.stream")
	if stream == nil || len(stream.sent) != 1 {
		t.Fatalf("unreliable publish to connected subscriber should ride the stream channel")
	}
}

func TestTopicHandleFrameStoresSubscribers(t *testing.T) {
	tm := newTopicManager(nil, &idGenerator{}, func() string { return "s" }, nil)
	tm.handleFrame(&Frame{
		Header:  Header{Resource: "topic", Method: "peers", Topic: "pose"},
		Payload: map[string]any{"subscribers": []any{"peer-a", "peer-b"}},
	})
	peers := tm.getTopicPeers("pose")
	if len(peers) != 2 {
		t.Fatalf("expected 2 subscribers, got %v", peers)
	}
}
