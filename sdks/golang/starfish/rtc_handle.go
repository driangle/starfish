package starfish

// RTC is the WebRTC data-plane handle returned by Client.RTC. It groups the
// peer-connection and data-channel operations behind a single accessor so the
// Client surface stays flat elsewhere. It holds a back-reference to its Client
// and carries no state of its own; when RTC was not enabled in ClientOptions its
// methods return ErrRTCNotEnabled or zero values.
type RTC struct {
	c *Client
}

// Connect establishes a WebRTC connection to a peer. When no channels are given,
// the standard control/stream/state channels are created.
func (r RTC) Connect(peerID string, channels ...string) error {
	if r.c.rtc == nil {
		return ErrRTCNotEnabled
	}
	return r.c.rtc.connect(peerID, channels)
}

// Disconnect tears down the WebRTC connection to a peer.
func (r RTC) Disconnect(peerID string) error {
	if r.c.rtc == nil {
		return ErrRTCNotEnabled
	}
	r.c.rtc.disconnect(peerID)
	return nil
}

// Send delivers a payload directly to a peer over the given data-channel label
// (e.g. RTCControlChannel).
func (r RTC) Send(peerID, channel string, payload map[string]any) error {
	if r.c.rtc == nil {
		return ErrRTCNotEnabled
	}
	return r.c.rtc.send(peerID, channel, payload)
}

// Peers returns a snapshot of all WebRTC peer connections.
func (r RTC) Peers() []RTCPeerInfo {
	if r.c.rtc == nil {
		return nil
	}
	return r.c.rtc.rtcPeers()
}

// IsPeerConnected reports whether a peer has an established RTC connection.
func (r RTC) IsPeerConnected(peerID string) bool {
	if r.c.rtc == nil {
		return false
	}
	return r.c.rtc.isPeerConnected(peerID)
}

// ConnectedPeers returns the IDs of all connected RTC peers.
func (r RTC) ConnectedPeers() []string {
	if r.c.rtc == nil {
		return nil
	}
	return r.c.rtc.getConnectedPeerIDs()
}

// OnPeersChange registers a handler invoked whenever the RTC peer set or a
// peer's state changes. Returns an unsubscribe function (a no-op if RTC is
// disabled).
func (r RTC) OnPeersChange(handler func([]RTCPeerInfo)) Unsubscribe {
	if r.c.rtc == nil {
		return func() {}
	}
	return r.c.rtc.onPeersChange(handler)
}
