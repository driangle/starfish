package starfish

import (
	"errors"
	"testing"
)

// stubRTCState is a minimal rtcState for transport-selection tests.
type stubRTCState struct {
	connected  map[string]bool
	topicPeers map[string][]string
}

func (s stubRTCState) isPeerConnected(peerID string) bool { return s.connected[peerID] }
func (s stubRTCState) getConnectedPeerIDs() []string {
	ids := []string{}
	for id, ok := range s.connected {
		if ok {
			ids = append(ids, id)
		}
	}
	return ids
}
func (s stubRTCState) getTopicPeers(topic string) []string { return s.topicPeers[topic] }

func msgFrame(to Target) *Frame {
	return &Frame{Header: Header{Resource: "message", Method: "send", To: to}}
}

func publishFrame(topic string) *Frame {
	return &Frame{Header: Header{Resource: "topic", Method: "publish", Topic: topic}}
}

func TestSelectTransportPreferWS(t *testing.T) {
	state := stubRTCState{connected: map[string]bool{"peer-a": true}}
	d, err := selectTransport(msgFrame(SingleTarget("peer-a")), &DeliveryOptions{PreferTransport: "ws"}, state)
	if err != nil || d.transport != TransportWS {
		t.Fatalf("prefer ws must force WebSocket: %+v err=%v", d, err)
	}
}

func TestSelectTransportPreferRTCConnected(t *testing.T) {
	state := stubRTCState{connected: map[string]bool{"peer-a": true}}
	d, err := selectTransport(msgFrame(SingleTarget("peer-a")), &DeliveryOptions{PreferTransport: "rtc"}, state)
	if err != nil || d.transport != TransportRTC || len(d.peers) != 1 {
		t.Fatalf("prefer rtc to connected peer must select RTC: %+v err=%v", d, err)
	}
}

func TestSelectTransportPreferRTCFallsBack(t *testing.T) {
	state := stubRTCState{connected: map[string]bool{}}
	d, err := selectTransport(msgFrame(SingleTarget("peer-a")), &DeliveryOptions{PreferTransport: "rtc"}, state)
	if err != nil || d.transport != TransportWS {
		t.Fatalf("prefer rtc with no peer must fall back to WS: %+v err=%v", d, err)
	}
}

func TestSelectTransportPreferRTCNoFallbackErrors(t *testing.T) {
	state := stubRTCState{connected: map[string]bool{}}
	no := false
	_, err := selectTransport(msgFrame(SingleTarget("peer-a")), &DeliveryOptions{PreferTransport: "rtc", Fallback: &no}, state)
	if err == nil {
		t.Fatalf("prefer rtc with fallback disabled must error when unavailable")
	}
	var sfErr *Error
	if !errors.As(err, &sfErr) || sfErr.Code != "transport.unavailable" {
		t.Fatalf("expected transport.unavailable, got %v", err)
	}
}

func TestSelectTransportAutoMessageToConnected(t *testing.T) {
	state := stubRTCState{connected: map[string]bool{"peer-a": true}}
	d, _ := selectTransport(msgFrame(SingleTarget("peer-a")), nil, state)
	if d.transport != TransportRTC {
		t.Fatalf("auto direct message to connected peer should prefer RTC: %+v", d)
	}
}

func TestSelectTransportAutoMessageToDisconnected(t *testing.T) {
	state := stubRTCState{connected: map[string]bool{}}
	d, _ := selectTransport(msgFrame(SingleTarget("peer-a")), nil, state)
	if d.transport != TransportWS {
		t.Fatalf("auto direct message to disconnected peer should use WS: %+v", d)
	}
}

func TestSelectTransportAutoReliablePublishUsesWS(t *testing.T) {
	state := stubRTCState{topicPeers: map[string][]string{"pose": {"peer-a"}}, connected: map[string]bool{"peer-a": true}}
	d, _ := selectTransport(publishFrame("pose"), &DeliveryOptions{Reliability: "reliable"}, state)
	if d.transport != TransportWS {
		t.Fatalf("reliable publish should use WS: %+v", d)
	}
}

func TestSelectTransportAutoUnreliablePublishUsesRTC(t *testing.T) {
	state := stubRTCState{topicPeers: map[string][]string{"pose": {"peer-a"}}, connected: map[string]bool{"peer-a": true}}
	d, _ := selectTransport(publishFrame("pose"), &DeliveryOptions{Reliability: "unreliable"}, state)
	if d.transport != TransportRTC || len(d.peers) != 1 {
		t.Fatalf("unreliable publish to connected subscriber should use RTC: %+v", d)
	}
}

func TestSelectTransportNilStateUsesWS(t *testing.T) {
	d, err := selectTransport(msgFrame(SingleTarget("peer-a")), nil, nil)
	if err != nil || d.transport != TransportWS {
		t.Fatalf("nil rtc state must use WS: %+v err=%v", d, err)
	}
}

func TestRTCChannelForDelivery(t *testing.T) {
	if rtcChannelForDelivery(nil) != RTCControlChannel {
		t.Fatalf("nil delivery should map to control channel")
	}
	if rtcChannelForDelivery(&DeliveryOptions{Reliability: "unreliable"}) != RTCStreamChannel {
		t.Fatalf("unreliable should map to stream channel")
	}
	if rtcChannelForDelivery(&DeliveryOptions{Reliability: "reliable"}) != RTCControlChannel {
		t.Fatalf("reliable should map to control channel")
	}
}

func TestResolveAvailablePeersTopicIntersection(t *testing.T) {
	state := stubRTCState{
		topicPeers: map[string][]string{"pose": {"peer-a", "peer-b", "peer-c"}},
		connected:  map[string]bool{"peer-a": true, "peer-c": true},
	}
	peers := resolveAvailablePeers(publishFrame("pose"), state)
	if len(peers) != 2 {
		t.Fatalf("only connected subscribers should be returned, got %v", peers)
	}
}

func TestPublishTransport_RetainForcesWS(t *testing.T) {
	// A retained publish must reach the server to be cached (§8.4): it rides WS
	// even when a connected RTC topic peer exists and preferTransport is rtc.
	state := stubRTCState{
		topicPeers: map[string][]string{"lights": {"peer-a"}},
		connected:  map[string]bool{"peer-a": true},
	}
	opts := &PublishOptions{Retain: true, Delivery: &DeliveryOptions{PreferTransport: "rtc"}}
	d, err := publishTransport(publishFrame("lights"), opts, state)
	if err != nil {
		t.Fatalf("publishTransport: %v", err)
	}
	if d.transport != TransportWS {
		t.Fatalf("retained publish must select WS, got %+v", d)
	}
}

func TestPublishTransport_NonRetainedUsesRouting(t *testing.T) {
	// Without retain, an unreliable publish to a connected peer still prefers RTC.
	state := stubRTCState{
		topicPeers: map[string][]string{"pose": {"peer-a"}},
		connected:  map[string]bool{"peer-a": true},
	}
	opts := &PublishOptions{Delivery: &DeliveryOptions{Reliability: "unreliable"}}
	d, err := publishTransport(publishFrame("pose"), opts, state)
	if err != nil {
		t.Fatalf("publishTransport: %v", err)
	}
	if d.transport != TransportRTC {
		t.Fatalf("unreliable publish to connected peer should select RTC, got %+v", d)
	}
}
