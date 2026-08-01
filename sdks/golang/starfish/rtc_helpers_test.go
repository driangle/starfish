package starfish

import (
	"context"
	"errors"
	"sync"
)

// fakePeerConnection is a peerConnectionLike test double that records calls and
// lets tests drive lifecycle callbacks, so the RTC layer can be exercised
// without a real WebRTC stack.
type fakePeerConnection struct {
	mu sync.Mutex

	signalingState  string
	connectionState string
	localDesc       *SessionDescription
	localDescs      []SessionDescription
	remoteDescs     []SessionDescription
	iceCandidates   []ICECandidateInit
	dataChannels    []*fakeDataChannel
	closed          bool
	addICEErr       bool

	iceServers []ICEServer

	onICE       func(*ICECandidateInit)
	onDC        func(dataChannelLike)
	onState     func(string)
	onTrack     func(RemoteTrack)
	onSignaling func(string)

	addedTracks    []TrackLocal
	removedSenders []rtpSender
}

func (f *fakePeerConnection) CreateOffer() (SessionDescription, error) {
	return SessionDescription{Type: "offer", SDP: "mock-offer-sdp"}, nil
}

func (f *fakePeerConnection) CreateAnswer() (SessionDescription, error) {
	return SessionDescription{Type: "answer", SDP: "mock-answer-sdp"}, nil
}

func (f *fakePeerConnection) SetLocalDescription(d SessionDescription) error {
	f.localDescs = append(f.localDescs, d)
	desc := d
	f.localDesc = &desc
	return nil
}

func (f *fakePeerConnection) SetRemoteDescription(d SessionDescription) error {
	f.remoteDescs = append(f.remoteDescs, d)
	return nil
}

func (f *fakePeerConnection) AddICECandidate(c ICECandidateInit) error {
	if f.addICEErr {
		return errors.New("add ice candidate failed")
	}
	f.iceCandidates = append(f.iceCandidates, c)
	return nil
}

func (f *fakePeerConnection) CreateDataChannel(label string, _ dataChannelInit) (dataChannelLike, error) {
	dc := newFakeDataChannel(label)
	f.dataChannels = append(f.dataChannels, dc)
	return dc, nil
}

func (f *fakePeerConnection) SignalingState() string                    { return f.signalingState }
func (f *fakePeerConnection) ConnectionState() string                   { return f.connectionState }
func (f *fakePeerConnection) LocalDescription() *SessionDescription     { return f.localDesc }
func (f *fakePeerConnection) Close() error                              { f.closed = true; return nil }
func (f *fakePeerConnection) OnICECandidate(fn func(*ICECandidateInit)) { f.onICE = fn }
func (f *fakePeerConnection) OnDataChannel(fn func(dataChannelLike))    { f.onDC = fn }
func (f *fakePeerConnection) OnConnectionStateChange(fn func(string))   { f.onState = fn }
func (f *fakePeerConnection) OnTrack(fn func(RemoteTrack))              { f.onTrack = fn }
func (f *fakePeerConnection) OnSignalingStateChange(fn func(string))    { f.onSignaling = fn }

func (f *fakePeerConnection) AddTrack(track TrackLocal) (rtpSender, error) {
	f.addedTracks = append(f.addedTracks, track)
	return &fakeRTPSender{track: track}, nil
}

func (f *fakePeerConnection) RemoveTrack(sender rtpSender) error {
	f.removedSenders = append(f.removedSenders, sender)
	return nil
}

func (f *fakePeerConnection) triggerTrack(t RemoteTrack) {
	if f.onTrack != nil {
		f.onTrack(t)
	}
}

func (f *fakePeerConnection) triggerSignaling(state string) {
	f.signalingState = state
	if f.onSignaling != nil {
		f.onSignaling(state)
	}
}

// fakeRTPSender is an rtpSender test double recording ReplaceTrack calls.
type fakeRTPSender struct {
	track    TrackLocal
	replaced []TrackLocal
}

func (s *fakeRTPSender) ReplaceTrack(track TrackLocal) error {
	s.track = track
	s.replaced = append(s.replaced, track)
	return nil
}

// fakeTrackLocal is a TrackLocal test double.
type fakeTrackLocal struct{ id string }

func (t *fakeTrackLocal) ID() string { return t.id }

// fakeRemoteTrack is a RemoteTrack test double.
type fakeRemoteTrack struct {
	id       string
	kind     string
	streamID string
}

func (t *fakeRemoteTrack) ID() string       { return t.id }
func (t *fakeRemoteTrack) Kind() string     { return t.kind }
func (t *fakeRemoteTrack) StreamID() string { return t.streamID }

func (f *fakePeerConnection) triggerState(s string) {
	f.connectionState = s
	if f.onState != nil {
		f.onState(s)
	}
}

func (f *fakePeerConnection) triggerDataChannel(dc dataChannelLike) {
	if f.onDC != nil {
		f.onDC(dc)
	}
}

func (f *fakePeerConnection) triggerICE(c *ICECandidateInit) {
	if f.onICE != nil {
		f.onICE(c)
	}
}

// fakeDataChannel is a dataChannelLike test double.
type fakeDataChannel struct {
	label      string
	readyState string
	sent       [][]byte
	closed     bool
	onOpen     func()
	onClose    func()
	onMessage  func([]byte)
}

func newFakeDataChannel(label string) *fakeDataChannel {
	return &fakeDataChannel{label: label, readyState: "open"}
}

func (d *fakeDataChannel) Label() string      { return d.label }
func (d *fakeDataChannel) ReadyState() string { return d.readyState }
func (d *fakeDataChannel) Send(data []byte) error {
	d.sent = append(d.sent, data)
	return nil
}
func (d *fakeDataChannel) Close() error             { d.closed = true; return nil }
func (d *fakeDataChannel) OnOpen(f func())          { d.onOpen = f }
func (d *fakeDataChannel) OnClose(f func())         { d.onClose = f }
func (d *fakeDataChannel) OnMessage(f func([]byte)) { d.onMessage = f }

func (d *fakeDataChannel) triggerMessage(data []byte) {
	if d.onMessage != nil {
		d.onMessage(data)
	}
}

func (d *fakeDataChannel) triggerClose() {
	if d.onClose != nil {
		d.onClose()
	}
}

// fakeSender records frames written to the WebSocket.
type fakeSender struct {
	mu     sync.Mutex
	frames []*Frame
}

func (s *fakeSender) send(_ context.Context, f *Frame) error {
	s.mu.Lock()
	s.frames = append(s.frames, f)
	s.mu.Unlock()
	return nil
}

func (s *fakeSender) sent() []*Frame {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]*Frame, len(s.frames))
	copy(out, s.frames)
	return out
}

func (s *fakeSender) byMethod(resource, method string) []*Frame {
	var out []*Frame
	for _, f := range s.sent() {
		if f.Header.Resource == resource && f.Header.Method == method {
			out = append(out, f)
		}
	}
	return out
}

// newFakeFactory returns a factory that records the peer connections it builds.
func newFakeFactory() (peerConnectionFactory, *[]*fakePeerConnection) {
	created := &[]*fakePeerConnection{}
	factory := func(ice []ICEServer) (peerConnectionLike, error) {
		pc := &fakePeerConnection{signalingState: "stable", iceServers: ice}
		*created = append(*created, pc)
		return pc, nil
	}
	return factory, created
}

// newTestRTCManager builds an rtcManager backed by fakes.
func newTestRTCManager(session string) (*rtcManager, *fakeSender, *[]*fakePeerConnection) {
	sender := &fakeSender{}
	factory, created := newFakeFactory()
	m := newRTCManager(sender, &idGenerator{}, func() string { return session }, RTCOptions{factory: factory})
	return m, sender, created
}

// rtcEvent builds an inbound rtc/* event frame from a peer.
func rtcEvent(method, from string, payload map[string]any) *Frame {
	return &Frame{
		Header: Header{
			Resource: "rtc",
			Method:   method,
			Kind:     "event",
			Session:  "test-session",
			From:     from,
		},
		Payload: payload,
	}
}
