package starfish

import (
	"context"
	"errors"
	"fmt"
	"sync"
)

// mediaPublisher is the outbound side of the media plane (spec §18). It owns
// local publications, resolves declarative scope → target peers, attaches tracks
// per peer, sends the media.map track↔topic tag, and re-applies publications as
// session membership changes. Scope resolution is declarative, leaving room for a
// future SFU topology strategy (RFC 0001 §9).

type mediaPublisher struct {
	rtc       *rtcManager
	session   func() string
	clientID  func() string
	conn      frameSender
	idg       *idGenerator
	registrar *topicRegistrar

	mu               sync.Mutex
	publications     map[string]*publicationState
	topicSubscribers map[string]map[string]bool
}

func newMediaPublisher(rtc *rtcManager, session, clientID func() string, conn frameSender, idg *idGenerator) *mediaPublisher {
	return &mediaPublisher{
		rtc:              rtc,
		session:          session,
		clientID:         clientID,
		conn:             conn,
		idg:              idg,
		registrar:        newTopicRegistrar(conn, idg, session),
		publications:     map[string]*publicationState{},
		topicSubscribers: map[string]map[string]bool{},
	}
}

func (p *mediaPublisher) share(ctx context.Context, track TrackLocal, scope resolvedScope) *Publication {
	st := &publicationState{
		id:             p.idg.Next("pub"),
		track:          track,
		scope:          scope,
		enabled:        true,
		senders:        map[string]rtpSender{},
		senderTrackIDs: map[string]string{},
	}

	p.mu.Lock()
	p.publications[st.id] = st
	// Register publisher interest so the server delivers the topic/peers map even
	// though we don't subscribe to our own topic (§17.2 / §18.3).
	if scope.kind == scopeTopic && scope.topic != "" {
		p.registrar.add(scope.topic)
	}
	for _, peerID := range p.resolveTargets(scope) {
		p.applyToPeer(st, peerID)
	}
	// Audience peers not yet connected: open a pc best-effort; the churn handler
	// adds the track once the connection is established.
	var pending []string
	if scope.kind == scopeAudience {
		for _, peerID := range scope.to {
			if !p.rtc.hasPeer(peerID) {
				pending = append(pending, peerID)
			}
		}
	}
	p.mu.Unlock()

	// Best-effort: open connections to not-yet-connected audience peers. Honor ctx
	// cancellation so a cancelled Share stops issuing further connection attempts.
	for _, peerID := range pending {
		if ctx != nil && ctx.Err() != nil {
			break
		}
		_ = p.rtc.connect(peerID, nil)
	}

	return &Publication{pub: p, st: st}
}

// setTopicSubscribers reconciles topic publications when a topic's subscriber set
// changes (topic/peers).
func (p *mediaPublisher) setTopicSubscribers(topic string, subscribers []string) {
	set := make(map[string]bool, len(subscribers))
	for _, s := range subscribers {
		set[s] = true
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.topicSubscribers[topic] = set
	for _, st := range p.publications {
		if st.scope.kind == scopeTopic && st.scope.topic == topic {
			p.reconcile(st)
		}
	}
}

// onPeerConnected adds any session/audience-scoped tracks to a newly connected peer.
func (p *mediaPublisher) onPeerConnected(peerID string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, st := range p.publications {
		if _, has := st.senders[peerID]; has {
			continue
		}
		if p.targets(st.scope, peerID) {
			p.applyToPeer(st, peerID)
		}
	}
}

// onPeerDisconnected drops per-peer sender bookkeeping for a departed peer.
func (p *mediaPublisher) onPeerDisconnected(peerID string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, st := range p.publications {
		delete(st.senders, peerID)
		delete(st.senderTrackIDs, peerID)
	}
}

// --- internals (assume p.mu held unless noted) ---

func (p *mediaPublisher) setEnabled(st *publicationState, enabled bool) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	st.enabled = enabled
	next := st.track
	if !enabled {
		next = nil
	}
	var errs []error
	for peerID, sender := range st.senders {
		if err := sender.ReplaceTrack(next); err != nil {
			errs = append(errs, fmt.Errorf("starfish: media set-enabled peer %s: %w", peerID, err))
		}
	}
	return errors.Join(errs...)
}

func (p *mediaPublisher) replaceTrack(st *publicationState, track TrackLocal) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	st.track = track
	if !st.enabled {
		return nil // muted: unmute will apply the new track
	}
	var errs []error
	for peerID, sender := range st.senders {
		if err := sender.ReplaceTrack(track); err != nil {
			errs = append(errs, fmt.Errorf("starfish: media replace-track peer %s: %w", peerID, err))
		}
	}
	return errors.Join(errs...)
}

func (p *mediaPublisher) unshare(st *publicationState) error {
	p.mu.Lock()
	var errs []error
	for peerID := range st.senders {
		if err := p.removeFromPeer(st, peerID); err != nil {
			errs = append(errs, fmt.Errorf("starfish: media stop peer %s: %w", peerID, err))
		}
	}
	delete(p.publications, st.id)
	// Withdraw publisher interest once the last publication on the topic stops,
	// and drop the now-irrelevant cached subscriber set (§17.2).
	if st.scope.kind == scopeTopic && st.scope.topic != "" {
		if p.registrar.remove(st.scope.topic) {
			delete(p.topicSubscribers, st.scope.topic)
		}
	}
	p.mu.Unlock()

	if stopper, ok := st.track.(interface{ Stop() }); ok {
		stopper.Stop()
	}
	return errors.Join(errs...)
}

// targets reports whether peerID is currently a target of scope.
func (p *mediaPublisher) targets(scope resolvedScope, peerID string) bool {
	switch scope.kind {
	case scopeSession:
		return p.rtc.isPeerConnected(peerID)
	case scopeAudience:
		for _, id := range scope.to {
			if id == peerID {
				return p.rtc.isPeerConnected(peerID)
			}
		}
		return false
	case scopeTopic:
		subs := p.topicSubscribers[scope.topic]
		return subs[peerID] && p.rtc.isPeerConnected(peerID)
	}
	return false
}

func (p *mediaPublisher) resolveTargets(scope resolvedScope) []string {
	switch scope.kind {
	case scopeSession:
		return p.rtc.getConnectedPeerIDs()
	case scopeAudience:
		out := make([]string, 0, len(scope.to))
		for _, id := range scope.to {
			if p.rtc.isPeerConnected(id) {
				out = append(out, id)
			}
		}
		return out
	case scopeTopic:
		subs := p.topicSubscribers[scope.topic]
		out := make([]string, 0, len(subs))
		for id := range subs {
			if p.rtc.isPeerConnected(id) {
				out = append(out, id)
			}
		}
		return out
	}
	return nil
}

func (p *mediaPublisher) reconcile(st *publicationState) {
	desired := make(map[string]bool)
	for _, id := range p.resolveTargets(st.scope) {
		desired[id] = true
	}
	for id := range desired {
		if _, has := st.senders[id]; !has {
			p.applyToPeer(st, id)
		}
	}
	for id := range st.senders {
		if !desired[id] {
			_ = p.removeFromPeer(st, id) // internal churn: best-effort teardown
		}
	}
}

func (p *mediaPublisher) applyToPeer(st *publicationState, peerID string) {
	if _, has := st.senders[peerID]; has {
		return
	}
	sender, err := p.rtc.addTrackToPeer(peerID, st.track)
	if err != nil {
		return
	}
	st.senders[peerID] = sender
	st.senderTrackIDs[peerID] = st.track.ID()
	if !st.enabled {
		_ = sender.ReplaceTrack(nil)
	}
	p.sendMediaMap(peerID)
	p.rtc.renegotiate(peerID)
}

func (p *mediaPublisher) removeFromPeer(st *publicationState, peerID string) error {
	sender, has := st.senders[peerID]
	if !has {
		return nil
	}
	delete(st.senders, peerID)
	delete(st.senderTrackIDs, peerID)
	err := p.rtc.removeTrackFromPeer(peerID, sender)
	p.sendMediaMap(peerID)
	p.rtc.renegotiate(peerID)
	return err
}

// sendMediaMap sends the current track↔topic map for everything shared with
// peerID over the control channel (spec §18.4). Caller holds p.mu.
func (p *mediaPublisher) sendMediaMap(peerID string) {
	session := p.session()
	if session == "" {
		return
	}
	tracks := []any{}
	for _, st := range p.publications {
		if trackID, has := st.senderTrackIDs[peerID]; has {
			var topic any
			if st.scope.kind == scopeTopic {
				topic = st.scope.topic
			}
			tracks = append(tracks, map[string]any{"trackId": trackID, "topic": topic})
		}
	}

	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       p.idg.Next("media"),
			Resource: "media",
			Method:   "map",
			Kind:     "event",
			Session:  session,
			From:     p.clientID(),
			To:       SingleTarget(peerID),
		},
		Payload: map[string]any{"tracks": tracks},
	}
	// Control channel may not be open yet; the map re-sends on the next track change.
	_ = p.rtc.sendToPeer(peerID, RTCControlChannel, frame)
}
