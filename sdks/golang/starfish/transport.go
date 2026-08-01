package starfish

// Transport represents a message transport layer.
type Transport string

const (
	// TransportWS forces delivery over the WebSocket control plane.
	TransportWS Transport = "ws"
	// TransportRTC forces delivery over a WebRTC data channel.
	TransportRTC Transport = "rtc"
	// TransportAuto lets the SDK choose the transport per the routing rules
	// (§16). It is the default when PreferTransport is unset.
	TransportAuto Transport = "auto"
)

// transportDecision is the outcome of transport selection. When transport is
// RTC, peers lists the connected peers the frame should be sent to.
type transportDecision struct {
	transport Transport
	peers     []string
}

// rtcState exposes the peer/topic knowledge transport selection needs. It is
// nil when RTC is disabled.
type rtcState interface {
	isPeerConnected(peerID string) bool
	getConnectedPeerIDs() []string
	getTopicPeers(topic string) []string
}

// composedRTCState combines an rtcManager's peer knowledge with a caller-provided
// topic-peers resolver (topics knows its subscription map; messaging does not).
type composedRTCState struct {
	m            *rtcManager
	topicPeersFn func(topic string) []string
}

func (c composedRTCState) isPeerConnected(peerID string) bool { return c.m.isPeerConnected(peerID) }
func (c composedRTCState) getConnectedPeerIDs() []string      { return c.m.getConnectedPeerIDs() }
func (c composedRTCState) getTopicPeers(topic string) []string {
	if c.topicPeersFn == nil {
		return nil
	}
	return c.topicPeersFn(topic)
}

// newRTCState builds an rtcState, or returns nil when RTC is disabled.
func newRTCState(m *rtcManager, topicPeers func(topic string) []string) rtcState {
	if m == nil {
		return nil
	}
	return composedRTCState{m: m, topicPeersFn: topicPeers}
}

// selectTransport determines which transport to use for a frame, honoring the
// preferTransport hint. See protocol spec §16.
func selectTransport(frame *Frame, delivery *DeliveryOptions, state rtcState) (transportDecision, error) {
	prefer := TransportAuto
	if delivery != nil && delivery.PreferTransport != "" {
		prefer = delivery.PreferTransport
	}

	switch prefer {
	case TransportWS:
		return transportDecision{transport: TransportWS}, nil
	case TransportRTC:
		return selectRTC(frame, delivery, state)
	default:
		return selectAuto(frame, delivery, state), nil
	}
}

func selectRTC(frame *Frame, delivery *DeliveryOptions, state rtcState) (transportDecision, error) {
	peers := resolveAvailablePeers(frame, state)
	if len(peers) > 0 {
		return transportDecision{transport: TransportRTC, peers: peers}, nil
	}
	if delivery != nil && delivery.Fallback != nil && !*delivery.Fallback {
		return transportDecision{}, &Error{
			Code:     "transport.unavailable",
			Resource: "rtc",
			Message:  "RTC transport is not available and fallback is disabled",
			Retry:    true,
		}
	}
	return transportDecision{transport: TransportWS}, nil
}

func selectAuto(frame *Frame, delivery *DeliveryOptions, state rtcState) transportDecision {
	h := frame.Header
	switch h.Resource {
	case "data", "session", "presence", "pool":
		return transportDecision{transport: TransportWS}
	case "topic":
		if h.Method != "publish" {
			return transportDecision{transport: TransportWS}
		}
		if reliabilityOf(delivery) != ReliabilityUnreliable && reliabilityOf(delivery) != ReliabilityLatest {
			return transportDecision{transport: TransportWS}
		}
		peers := resolveAvailablePeers(frame, state)
		if len(peers) > 0 {
			return transportDecision{transport: TransportRTC, peers: peers}
		}
		return transportDecision{transport: TransportWS}
	case "message":
		if h.Method != "send" {
			return transportDecision{transport: TransportWS}
		}
		peers := resolveAvailablePeers(frame, state)
		if len(peers) > 0 {
			return transportDecision{transport: TransportRTC, peers: peers}
		}
		return transportDecision{transport: TransportWS}
	default:
		return transportDecision{transport: TransportWS}
	}
}

// resolveAvailablePeers returns the connected peers a frame can be sent to over
// RTC. For topic publishes it intersects the topic's subscriber map with
// connected peers; for direct messages it intersects the `to` targets.
func resolveAvailablePeers(frame *Frame, state rtcState) []string {
	if state == nil {
		return nil
	}
	h := frame.Header
	var candidates []string
	if h.Resource == "topic" && h.Method == "publish" && h.Topic != "" {
		candidates = state.getTopicPeers(h.Topic)
	} else {
		candidates = h.To.Values()
	}
	out := make([]string, 0, len(candidates))
	for _, p := range candidates {
		if state.isPeerConnected(p) {
			out = append(out, p)
		}
	}
	return out
}

// rtcChannelForDelivery maps a delivery reliability to a data-channel label:
// unreliable rides the stream channel, everything else the control channel.
func rtcChannelForDelivery(delivery *DeliveryOptions) string {
	if reliabilityOf(delivery) == ReliabilityUnreliable {
		return RTCStreamChannel
	}
	return RTCControlChannel
}

func reliabilityOf(delivery *DeliveryOptions) Reliability {
	if delivery != nil && delivery.Reliability != "" {
		return delivery.Reliability
	}
	return ReliabilityReliable
}
