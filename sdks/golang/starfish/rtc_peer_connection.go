package starfish

import "context"

// channelConfig pairs a data-channel label with its WebRTC init options.
type channelConfig struct {
	label string
	init  dataChannelInit
}

// channelConfigs defines the three standard Starfish data channels. Control and
// state are reliable and ordered; stream is unordered and unreliable
// (maxRetransmits: 0). See protocol spec §15.
var channelConfigs = map[string]channelConfig{
	"control": {label: "starfish.control", init: dataChannelInit{Ordered: boolPtr(true)}},
	"stream":  {label: "starfish.stream", init: dataChannelInit{Ordered: boolPtr(false), MaxRetransmits: uint16Ptr(0)}},
	"state":   {label: "starfish.state", init: dataChannelInit{Ordered: boolPtr(true)}},
}

// channelSizeLimits bounds frame size per channel label. See protocol spec §26.
var channelSizeLimits = map[string]int{
	"starfish.control": MaxRTCControlSize,
	"starfish.stream":  MaxRTCStreamSize,
	"starfish.state":   MaxRTCControlSize,
}

// newPeerConnection builds a peer connection, wires its lifecycle callbacks, and
// registers it in the peer map. The initiator creates data channels itself; the
// answerer adopts them via OnDataChannel.
func (m *rtcManager) newPeerConnection(peerID string, isInitiator bool, channels []string) (*peerEntry, error) {
	pc, err := m.factory(m.resolveICEServers())
	if err != nil {
		return nil, err
	}

	entry := &peerEntry{
		pc:                pc,
		channels:          map[string]dataChannelLike{},
		requestedChannels: channels,
		state:             RTCConnecting,
		isInitiator:       isInitiator,
		neg:               newNegotiationState(isInitiator),
	}
	m.putPeer(peerID, entry)
	m.wirePeerConnection(peerID, entry)
	return entry, nil
}

// wirePeerConnection attaches ICE, data-channel, and connection-state callbacks.
func (m *rtcManager) wirePeerConnection(peerID string, entry *peerEntry) {
	pc := entry.pc

	pc.OnICECandidate(func(c *ICECandidateInit) {
		if c == nil {
			return // end-of-candidates sentinel
		}
		m.sendSignal("ice", "event", peerID, map[string]any{"candidate": candidateToMap(c)})
	})

	pc.OnDataChannel(func(dc dataChannelLike) {
		entry.mu.Lock()
		entry.channels[dc.Label()] = dc
		entry.mu.Unlock()
		m.setupDataChannel(peerID, entry, dc)
		m.updatePeers()
	})

	// Media plane (spec §18): surface inbound remote tracks and flush a deferred
	// renegotiation once signaling returns to "stable".
	pc.OnTrack(func(track RemoteTrack) {
		if m.onRemoteTrack != nil {
			m.onRemoteTrack(peerID, track)
		}
	})

	pc.OnSignalingStateChange(func(state string) {
		if state != "stable" {
			return
		}
		entry.mu.Lock()
		flush := entry.renegPending
		entry.renegPending = false
		entry.mu.Unlock()
		if flush {
			m.renegotiate(peerID)
		}
	})

	pc.OnConnectionStateChange(func(state string) {
		switch state {
		case "connected":
			entry.mu.Lock()
			entry.state = RTCConnected
			entry.mu.Unlock()
			m.updatePeers()
			m.sendSignal("connected", "event", peerID, nil)
		case "failed":
			entry.mu.Lock()
			entry.state = RTCFailed
			entry.mu.Unlock()
			m.updatePeers()
			m.sendSignal("disconnected", "event", peerID, map[string]any{"reason": "ice_failed"})
			pc.Close()
			m.removePeer(peerID)
			m.updatePeers()
		case "disconnected", "closed":
			pc.Close()
			m.removePeer(peerID)
			m.updatePeers()
		}
	})
}

// setupDataChannel wires inbound message handling and close cleanup for a
// channel. Oversize inbound frames are dropped silently (spec §26); every
// delivered frame is tagged transport=rtc so topic receivers can validate it.
func (m *rtcManager) setupDataChannel(peerID string, entry *peerEntry, dc dataChannelLike) {
	label := dc.Label()

	dc.OnOpen(func() {
		m.updatePeers()
	})

	dc.OnMessage(func(data []byte) {
		limit, ok := channelSizeLimits[label]
		if !ok {
			limit = MaxRTCControlSize
		}
		if len(data) > limit {
			return // silently drop oversize frames
		}
		frame, err := UnmarshalFrame(data)
		if err != nil {
			return
		}
		frame.Header.Transport = string(TransportRTC)
		if m.onFrame != nil {
			m.onFrame(frame)
		}
	})

	dc.OnClose(func() {
		entry.mu.Lock()
		delete(entry.channels, label)
		entry.mu.Unlock()
		m.updatePeers()
	})
}

// sendSignal emits an rtc/* signaling frame over the WebSocket to a peer.
func (m *rtcManager) sendSignal(method, kind, to string, payload map[string]any) {
	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       m.idg.Next("rtc"),
			Resource: "rtc",
			Method:   method,
			Kind:     kind,
			Session:  m.session(),
			To:       SingleTarget(to),
		},
		Payload: payload,
	}
	_ = m.conn.send(context.Background(), frame)
}

// resolveICEServers prefers server-provided ICE config (from welcome) and falls
// back to any client-configured servers.
func (m *rtcManager) resolveICEServers() []ICEServer {
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.serverICEServers) > 0 {
		return m.serverICEServers
	}
	return m.opts.ICEServers
}

func candidateToMap(c *ICECandidateInit) map[string]any {
	out := map[string]any{"candidate": c.Candidate}
	if c.SDPMid != nil {
		out["sdpMid"] = *c.SDPMid
	}
	if c.SDPMLineIndex != nil {
		out["sdpMLineIndex"] = *c.SDPMLineIndex
	}
	return out
}

func boolPtr(b bool) *bool       { return &b }
func uint16Ptr(v uint16) *uint16 { return &v }
