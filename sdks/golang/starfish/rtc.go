package starfish

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"sync"
	"time"
)

// RTC-related sentinel errors. Match them with errors.Is; errors that wrap them
// add the peer or channel that failed.
var (
	// ErrRTCNotEnabled is returned by RTC methods when the client was created
	// without RTC options.
	ErrRTCNotEnabled = errors.New("starfish: RTC is not enabled; provide RTC options in ClientOptions")
	// ErrRTCNoSession is returned when an RTC connection is attempted outside a
	// session.
	ErrRTCNoSession = errors.New("starfish: cannot establish an RTC connection without joining a session")
	// ErrNoRTCPeer is returned when a peer-scoped RTC operation targets a peer
	// with no established connection.
	ErrNoRTCPeer = errors.New("starfish: no RTC connection to peer")
	// ErrRTCChannelClosed is returned when sending on an RTC data channel that is
	// not open.
	ErrRTCChannelClosed = errors.New("starfish: RTC channel not open")
)

// Standard data-channel labels.
const (
	// RTCControlChannel is the reliable, ordered channel for control and
	// direct-message traffic.
	RTCControlChannel = "starfish.control"
	// RTCStreamChannel is the unreliable, unordered channel for high-rate stream
	// traffic where the latest value matters more than every value.
	RTCStreamChannel = "starfish.stream"
	// RTCStateChannel is the reliable, ordered channel for shared-state traffic.
	RTCStateChannel = "starfish.state"
)

// frameSender is the subset of the connection used to relay signaling frames.
type frameSender interface {
	send(ctx context.Context, f *Frame) error
}

// rtcManager owns peer connections, drives signaling, and routes data-channel
// traffic. It is created only when RTC is enabled.
type rtcManager struct {
	mu               sync.Mutex
	peers            map[string]*peerEntry
	serverICEServers []ICEServer

	conn    frameSender
	idg     *idGenerator
	session func() string
	opts    RTCOptions
	factory peerConnectionFactory

	// onFrame receives frames delivered over data channels.
	onFrame func(*Frame)

	// onRemoteTrack receives inbound media tracks (spec §18.4). Set by the media
	// plane; nil when media is not wired.
	onRemoteTrack func(peerID string, track RemoteTrack)

	handlersMu    sync.Mutex
	peersHandlers []func([]RTCPeerInfo)
}

func newRTCManager(conn frameSender, idg *idGenerator, session func() string, opts RTCOptions) *rtcManager {
	factory := opts.factory
	if factory == nil {
		factory = defaultPeerConnectionFactory
	}
	return &rtcManager{
		peers:   map[string]*peerEntry{},
		conn:    conn,
		idg:     idg,
		session: session,
		opts:    opts,
		factory: factory,
	}
}

// connect establishes an RTC connection to peerID as the impolite initiator.
func (m *rtcManager) connect(peerID string, channels []string) error {
	if m.session() == "" {
		return ErrRTCNoSession
	}
	if len(channels) == 0 {
		channels = defaultChannels
	}
	if m.hasPeer(peerID) {
		return nil
	}

	entry, err := m.newPeerConnection(peerID, true, channels)
	if err != nil {
		return err
	}
	m.updatePeers()

	m.sendSignal("connect", "request", peerID, map[string]any{"channels": toAnySlice(channels)})

	entry.mu.Lock()
	pc := entry.pc
	for _, name := range channels {
		cfg, ok := channelConfigs[name]
		if !ok {
			continue
		}
		dc, err := pc.CreateDataChannel(cfg.label, cfg.init)
		if err != nil {
			continue
		}
		entry.channels[cfg.label] = dc
		m.setupDataChannel(peerID, entry, dc)
	}

	offer, err := pc.CreateOffer()
	if err != nil {
		entry.mu.Unlock()
		return err
	}
	if err := pc.SetLocalDescription(offer); err != nil {
		entry.mu.Unlock()
		return err
	}
	local := offer
	if l := pc.LocalDescription(); l != nil {
		local = *l
	}
	entry.mu.Unlock()

	m.updatePeers()
	m.sendSignal("offer", "event", peerID, map[string]any{"sdp": local.SDP})
	return nil
}

// disconnect tears down the RTC connection to peerID and notifies the peer.
func (m *rtcManager) disconnect(peerID string) {
	entry := m.getPeer(peerID)
	if entry == nil {
		return
	}
	m.removePeer(peerID)
	m.sendSignal("disconnected", "event", peerID, map[string]any{"reason": "local_close"})
	entry.pc.Close()
	m.updatePeers()
}

// closeAll tears down every peer connection without notifying peers. Used on
// WebSocket disconnect, where RTC connections are always invalidated (spec §3.3).
func (m *rtcManager) closeAll() {
	m.mu.Lock()
	entries := make([]*peerEntry, 0, len(m.peers))
	for _, e := range m.peers {
		entries = append(entries, e)
	}
	m.peers = map[string]*peerEntry{}
	m.mu.Unlock()

	for _, e := range entries {
		e.pc.Close()
	}
	m.updatePeers()
}

// send wraps a payload in a message frame and delivers it over a data channel.
func (m *rtcManager) send(peerID, channel string, payload map[string]any) error {
	ts := time.Now().UnixMilli()
	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       m.idg.Next("rtc"),
			Resource: "message",
			Method:   "send",
			Kind:     "request",
			Session:  m.session(),
			To:       SingleTarget(peerID),
			Ts:       &ts,
		},
		Payload: payload,
	}
	return m.sendToPeer(peerID, channel, frame)
}

// sendToPeer delivers a full frame over a peer's data channel, enforcing the
// channel size limit.
func (m *rtcManager) sendToPeer(peerID, channel string, frame *Frame) error {
	entry := m.getPeer(peerID)
	if entry == nil {
		return fmt.Errorf("%w: %s", ErrNoRTCPeer, peerID)
	}
	entry.mu.Lock()
	dc := entry.channels[channel]
	entry.mu.Unlock()
	if dc == nil || dc.ReadyState() != "open" {
		return fmt.Errorf("%w: channel %s peer %s", ErrRTCChannelClosed, channel, peerID)
	}

	data, err := marshalFrame(frame)
	if err != nil {
		return err
	}
	limit, ok := channelSizeLimits[channel]
	if !ok {
		limit = MaxRTCControlSize
	}
	if err := ValidatePayloadSize(data, limit, fmt.Sprintf("RTC %s", channel)); err != nil {
		return err
	}
	return dc.Send(data)
}

// renegotiate runs the perfect-negotiation offer path for a peer after a media
// track add/remove (spec §18.3). pion does not fire onnegotiationneeded, so the
// media plane calls this explicitly. If the connection is mid-negotiation the
// request is deferred (renegPending) and flushed on the next return to "stable"
// via the OnSignalingStateChange handler. Glare on the resulting offer is handled
// by the existing inbound signaling handlers (impolite ignores, polite rolls back).
func (m *rtcManager) renegotiate(peerID string) {
	entry := m.getPeer(peerID)
	if entry == nil {
		return
	}
	if m.session() == "" {
		return
	}

	entry.mu.Lock()
	pc := entry.pc
	if entry.neg.makingOffer || pc.SignalingState() != "stable" {
		entry.renegPending = true
		entry.mu.Unlock()
		return
	}
	entry.neg.makingOffer = true
	offer, err := pc.CreateOffer()
	if err != nil {
		entry.neg.makingOffer = false
		entry.mu.Unlock()
		return
	}
	if err := pc.SetLocalDescription(offer); err != nil {
		entry.neg.makingOffer = false
		entry.mu.Unlock()
		return
	}
	local := offer
	if l := pc.LocalDescription(); l != nil {
		local = *l
	}
	entry.neg.makingOffer = false
	entry.mu.Unlock()

	m.sendSignal("offer", "event", peerID, map[string]any{"sdp": local.SDP})
}

// addTrackToPeer attaches a local track to a peer's connection and returns the
// RTP sender, or nil if there is no such peer.
func (m *rtcManager) addTrackToPeer(peerID string, track TrackLocal) (rtpSender, error) {
	entry := m.getPeer(peerID)
	if entry == nil {
		return nil, fmt.Errorf("%w: %s", ErrNoRTCPeer, peerID)
	}
	entry.mu.Lock()
	pc := entry.pc
	entry.mu.Unlock()
	return pc.AddTrack(track)
}

// removeTrackFromPeer detaches an RTP sender from a peer's connection. A missing
// peer is not an error: the track is already effectively detached.
func (m *rtcManager) removeTrackFromPeer(peerID string, sender rtpSender) error {
	entry := m.getPeer(peerID)
	if entry == nil {
		return nil
	}
	entry.mu.Lock()
	pc := entry.pc
	entry.mu.Unlock()
	return pc.RemoveTrack(sender)
}

// --- accessors ---

func (m *rtcManager) getPeerState(peerID string) (RTCPeerState, bool) {
	entry := m.getPeer(peerID)
	if entry == nil {
		return "", false
	}
	entry.mu.Lock()
	defer entry.mu.Unlock()
	return entry.state, true
}

func (m *rtcManager) isPeerConnected(peerID string) bool {
	s, ok := m.getPeerState(peerID)
	return ok && s == RTCConnected
}

func (m *rtcManager) getConnectedPeerIDs() []string {
	list := m.peerEntries()
	ids := make([]string, 0, len(list))
	for id, e := range list {
		e.mu.Lock()
		connected := e.state == RTCConnected
		e.mu.Unlock()
		if connected {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	return ids
}

func (m *rtcManager) getPeerConnection(peerID string) peerConnectionLike {
	entry := m.getPeer(peerID)
	if entry == nil {
		return nil
	}
	return entry.pc
}

// rtcPeers returns a snapshot of all peer connections.
func (m *rtcManager) rtcPeers() []RTCPeerInfo {
	return m.snapshot()
}

// onPeersChange registers a handler invoked whenever the peer set or a peer's
// state changes. Returns an unsubscribe function.
func (m *rtcManager) onPeersChange(h func([]RTCPeerInfo)) Unsubscribe {
	m.handlersMu.Lock()
	idx := len(m.peersHandlers)
	m.peersHandlers = append(m.peersHandlers, h)
	m.handlersMu.Unlock()
	return func() {
		m.handlersMu.Lock()
		if idx < len(m.peersHandlers) {
			m.peersHandlers[idx] = nil
		}
		m.handlersMu.Unlock()
	}
}

// setICEServers records server-provided ICE configuration from the welcome.
func (m *rtcManager) setICEServers(servers []ICEServer) {
	m.mu.Lock()
	m.serverICEServers = servers
	m.mu.Unlock()
}

// --- internal helpers ---

func (m *rtcManager) getPeer(id string) *peerEntry {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.peers[id]
}

func (m *rtcManager) putPeer(id string, e *peerEntry) {
	m.mu.Lock()
	m.peers[id] = e
	m.mu.Unlock()
}

func (m *rtcManager) removePeer(id string) {
	m.mu.Lock()
	delete(m.peers, id)
	m.mu.Unlock()
}

func (m *rtcManager) hasPeer(id string) bool {
	return m.getPeer(id) != nil
}

func (m *rtcManager) peerEntries() map[string]*peerEntry {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make(map[string]*peerEntry, len(m.peers))
	for id, e := range m.peers {
		out[id] = e
	}
	return out
}

func (m *rtcManager) snapshot() []RTCPeerInfo {
	list := m.peerEntries()
	infos := make([]RTCPeerInfo, 0, len(list))
	for id, e := range list {
		e.mu.Lock()
		chans := make([]string, 0, len(e.channels))
		for label := range e.channels {
			chans = append(chans, label)
		}
		state := e.state
		e.mu.Unlock()
		sort.Strings(chans)
		infos = append(infos, RTCPeerInfo{PeerID: id, State: state, Channels: chans})
	}
	sort.Slice(infos, func(i, j int) bool { return infos[i].PeerID < infos[j].PeerID })
	return infos
}

func (m *rtcManager) updatePeers() {
	infos := m.snapshot()
	m.handlersMu.Lock()
	handlers := make([]func([]RTCPeerInfo), len(m.peersHandlers))
	copy(handlers, m.peersHandlers)
	m.handlersMu.Unlock()
	for _, h := range handlers {
		if h != nil {
			h(infos)
		}
	}
}

func toAnySlice(strs []string) []any {
	out := make([]any, len(strs))
	for i, s := range strs {
		out[i] = s
	}
	return out
}
