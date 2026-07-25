package starfish

import (
	"fmt"

	"github.com/pion/webrtc/v4"
)

// This file is the only place the pion/webrtc dependency is used. Everything
// else in the RTC layer talks to the peerConnectionLike / dataChannelLike
// interfaces, which keeps signaling and orchestration testable without a real
// WebRTC stack.

// defaultPeerConnectionFactory builds a pion-backed peer connection.
func defaultPeerConnectionFactory(iceServers []ICEServer) (peerConnectionLike, error) {
	config := webrtc.Configuration{}
	for _, s := range iceServers {
		config.ICEServers = append(config.ICEServers, webrtc.ICEServer{
			URLs:       s.URLs,
			Username:   s.Username,
			Credential: s.Credential,
		})
	}

	pc, err := webrtc.NewPeerConnection(config)
	if err != nil {
		return nil, err
	}
	return &pionPeerConnection{pc: pc}, nil
}

// pionPeerConnection adapts *webrtc.PeerConnection to peerConnectionLike.
type pionPeerConnection struct {
	pc *webrtc.PeerConnection
}

func (p *pionPeerConnection) CreateOffer() (SessionDescription, error) {
	offer, err := p.pc.CreateOffer(nil)
	if err != nil {
		return SessionDescription{}, err
	}
	return fromPionDesc(offer), nil
}

func (p *pionPeerConnection) CreateAnswer() (SessionDescription, error) {
	answer, err := p.pc.CreateAnswer(nil)
	if err != nil {
		return SessionDescription{}, err
	}
	return fromPionDesc(answer), nil
}

func (p *pionPeerConnection) SetLocalDescription(desc SessionDescription) error {
	return p.pc.SetLocalDescription(toPionDesc(desc))
}

func (p *pionPeerConnection) SetRemoteDescription(desc SessionDescription) error {
	return p.pc.SetRemoteDescription(toPionDesc(desc))
}

func (p *pionPeerConnection) AddICECandidate(c ICECandidateInit) error {
	return p.pc.AddICECandidate(webrtc.ICECandidateInit{
		Candidate:     c.Candidate,
		SDPMid:        c.SDPMid,
		SDPMLineIndex: c.SDPMLineIndex,
	})
}

func (p *pionPeerConnection) CreateDataChannel(label string, init dataChannelInit) (dataChannelLike, error) {
	dc, err := p.pc.CreateDataChannel(label, &webrtc.DataChannelInit{
		Ordered:        init.Ordered,
		MaxRetransmits: init.MaxRetransmits,
	})
	if err != nil {
		return nil, err
	}
	return &pionDataChannel{dc: dc}, nil
}

func (p *pionPeerConnection) SignalingState() string {
	return p.pc.SignalingState().String()
}

func (p *pionPeerConnection) ConnectionState() string {
	return p.pc.ConnectionState().String()
}

func (p *pionPeerConnection) LocalDescription() *SessionDescription {
	desc := p.pc.LocalDescription()
	if desc == nil {
		return nil
	}
	d := fromPionDesc(*desc)
	return &d
}

func (p *pionPeerConnection) Close() error {
	return p.pc.Close()
}

func (p *pionPeerConnection) OnICECandidate(f func(*ICECandidateInit)) {
	p.pc.OnICECandidate(func(c *webrtc.ICECandidate) {
		if c == nil {
			// nil signals end-of-candidates; the higher layer ignores it.
			f(nil)
			return
		}
		init := c.ToJSON()
		f(&ICECandidateInit{
			Candidate:     init.Candidate,
			SDPMid:        init.SDPMid,
			SDPMLineIndex: init.SDPMLineIndex,
		})
	})
}

func (p *pionPeerConnection) OnDataChannel(f func(dataChannelLike)) {
	p.pc.OnDataChannel(func(dc *webrtc.DataChannel) {
		f(&pionDataChannel{dc: dc})
	})
}

func (p *pionPeerConnection) OnConnectionStateChange(f func(string)) {
	p.pc.OnConnectionStateChange(func(state webrtc.PeerConnectionState) {
		f(state.String())
	})
}

func (p *pionPeerConnection) OnSignalingStateChange(f func(string)) {
	p.pc.OnSignalingStateChange(func(state webrtc.SignalingState) {
		f(state.String())
	})
}

// AddTrack attaches a local media track and returns its RTP sender. The track
// must be a pion webrtc.TrackLocal (the only concrete TrackLocal in production).
func (p *pionPeerConnection) AddTrack(track TrackLocal) (rtpSender, error) {
	local, ok := track.(webrtc.TrackLocal)
	if !ok {
		return nil, fmt.Errorf("starfish: track must be a pion webrtc.TrackLocal, got %T", track)
	}
	sender, err := p.pc.AddTrack(local)
	if err != nil {
		return nil, err
	}
	return &pionRTPSender{sender: sender}, nil
}

func (p *pionPeerConnection) RemoveTrack(sender rtpSender) error {
	ps, ok := sender.(*pionRTPSender)
	if !ok {
		return fmt.Errorf("starfish: sender is not a pion RTP sender: %T", sender)
	}
	return p.pc.RemoveTrack(ps.sender)
}

func (p *pionPeerConnection) OnTrack(f func(RemoteTrack)) {
	p.pc.OnTrack(func(track *webrtc.TrackRemote, _ *webrtc.RTPReceiver) {
		f(&pionRemoteTrack{track: track})
	})
}

// pionRTPSender adapts *webrtc.RTPSender to the rtpSender seam.
type pionRTPSender struct {
	sender *webrtc.RTPSender
}

// ReplaceTrack swaps the outgoing track. A nil track detaches the sender so no
// media flows; pion accepts a nil TrackLocal for this.
func (p *pionRTPSender) ReplaceTrack(track TrackLocal) error {
	if track == nil {
		return p.sender.ReplaceTrack(nil)
	}
	local, ok := track.(webrtc.TrackLocal)
	if !ok {
		return fmt.Errorf("starfish: track must be a pion webrtc.TrackLocal, got %T", track)
	}
	return p.sender.ReplaceTrack(local)
}

// pionRemoteTrack adapts *webrtc.TrackRemote to the RemoteTrack seam while
// exposing the raw pion track for power users (reading RTP).
type pionRemoteTrack struct {
	track *webrtc.TrackRemote
}

func (p *pionRemoteTrack) ID() string       { return p.track.ID() }
func (p *pionRemoteTrack) Kind() string     { return p.track.Kind().String() }
func (p *pionRemoteTrack) StreamID() string { return p.track.StreamID() }

// Underlying returns the raw pion remote track, so callers can read RTP packets.
func (p *pionRemoteTrack) Underlying() *webrtc.TrackRemote { return p.track }

// RawRemoteTrack returns the underlying pion *webrtc.TrackRemote for a RemoteTrack
// surfaced by this SDK, or nil for a track from another backend (e.g. a test fake).
// It is the media-plane counterpart to the raw PeerConnection escape hatch.
func RawRemoteTrack(t RemoteTrack) *webrtc.TrackRemote {
	if pt, ok := t.(*pionRemoteTrack); ok {
		return pt.track
	}
	return nil
}

// Underlying returns the raw pion peer connection for the escape hatch.
func (p *pionPeerConnection) Underlying() *webrtc.PeerConnection {
	return p.pc
}

// pionDataChannel adapts *webrtc.DataChannel to dataChannelLike.
type pionDataChannel struct {
	dc *webrtc.DataChannel
}

func (d *pionDataChannel) Label() string      { return d.dc.Label() }
func (d *pionDataChannel) ReadyState() string { return d.dc.ReadyState().String() }
func (d *pionDataChannel) Close() error       { return d.dc.Close() }

// Send transmits the frame as a text message so it interoperates with SDKs
// that send JSON strings over the channel.
func (d *pionDataChannel) Send(data []byte) error {
	return d.dc.SendText(string(data))
}

func (d *pionDataChannel) OnOpen(f func())  { d.dc.OnOpen(f) }
func (d *pionDataChannel) OnClose(f func()) { d.dc.OnClose(f) }
func (d *pionDataChannel) OnMessage(f func([]byte)) {
	d.dc.OnMessage(func(msg webrtc.DataChannelMessage) {
		f(msg.Data)
	})
}

// PeerConnection returns the underlying pion peer connection for a peer, or nil
// if RTC is disabled or there is no such peer. It is an escape hatch for
// advanced use (e.g. adding media tracks) not covered by the SDK surface.
func (c *Client) PeerConnection(peerID string) *webrtc.PeerConnection {
	if c.rtc == nil {
		return nil
	}
	if pion, ok := c.rtc.getPeerConnection(peerID).(*pionPeerConnection); ok {
		return pion.pc
	}
	return nil
}

func toPionDesc(desc SessionDescription) webrtc.SessionDescription {
	return webrtc.SessionDescription{Type: toSDPType(desc.Type), SDP: desc.SDP}
}

func fromPionDesc(desc webrtc.SessionDescription) SessionDescription {
	return SessionDescription{Type: desc.Type.String(), SDP: desc.SDP}
}

func toSDPType(s string) webrtc.SDPType {
	switch s {
	case "offer":
		return webrtc.SDPTypeOffer
	case "answer":
		return webrtc.SDPTypeAnswer
	case "pranswer":
		return webrtc.SDPTypePranswer
	case "rollback":
		return webrtc.SDPTypeRollback
	default:
		return webrtc.SDPType(0)
	}
}
