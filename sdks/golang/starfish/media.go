package starfish

import (
	"context"
	"fmt"
	"sync"
)

// Media is the realtime media-plane facade (mesh topology, spec §18, RFC 0001).
// Clients Share a local pion track scoped to the whole session, a subset of peers,
// or a topic, and receive remote tracks as RemoteStream{PeerID, Topic, Track}.
// Renegotiation and glare are handled by the RTC layer (spec §18.3).
//
// It is a thin facade over the outbound publisher and inbound receiver: it maps
// session membership churn (from the RTC peers observable) to both and routes the
// control frames (media.map, topic/peers).
type Media struct {
	publisher *mediaPublisher
	receiver  *mediaReceiver
	topics    *topicManager

	mu                 sync.Mutex
	connectedPeers     map[string]bool
	mediaSubscriptions map[string]bool
}

func newMedia(rtc *rtcManager, session, clientID func() string, conn frameSender, idg *idGenerator, topics *topicManager) *Media {
	m := &Media{
		publisher:          newMediaPublisher(rtc, session, clientID, conn, idg),
		receiver:           newMediaReceiver(),
		topics:             topics,
		connectedPeers:     map[string]bool{},
		mediaSubscriptions: map[string]bool{},
	}
	rtc.onRemoteTrack = m.receiver.handleRemoteTrack
	rtc.onPeersChange(m.handlePeersChange)
	return m
}

// Share shares a local media track. Pass a zero ShareOptions{} (or leave both To
// and Topic unset) to share to the whole session. ctx bounds the best-effort
// setup work (opening connections to not-yet-connected audience peers); cancelling
// it stops those pending connection attempts but does not retract already-attached
// tracks — use the returned Publication's Stop for that.
func (m *Media) Share(ctx context.Context, track TrackLocal, opts ShareOptions) *Publication {
	return m.publisher.share(ctx, track, resolveScope(opts))
}

// Subscribe declares interest in a media topic, reusing the data-topic
// subscription authority (spec §18.3).
func (m *Media) Subscribe(ctx context.Context, topic string) error {
	if err := m.topics.subscribe(ctx, topic); err != nil {
		return fmt.Errorf("starfish: media subscribe %q: %w", topic, err)
	}
	m.mu.Lock()
	m.mediaSubscriptions[topic] = true
	m.mu.Unlock()
	return nil
}

// Unsubscribe withdraws interest in a media topic.
func (m *Media) Unsubscribe(ctx context.Context, topic string) error {
	m.mu.Lock()
	delete(m.mediaSubscriptions, topic)
	m.mu.Unlock()
	if err := m.topics.unsubscribe(ctx, topic); err != nil {
		return fmt.Errorf("starfish: media unsubscribe %q: %w", topic, err)
	}
	return nil
}

// Streams returns a channel yielding inbound remote streams: those already known,
// then each new one as it arrives. Each call returns an independent channel.
//
// Delivery is buffered and lossy: the channel holds up to streamChannelBuffer
// streams, and if the caller does not drain it fast enough, further streams are
// dropped for that channel rather than blocking the RTC callback. For lossless
// delivery, use OnStream instead (or drain the channel promptly).
func (m *Media) Streams() <-chan RemoteStream {
	return m.receiver.streams()
}

// RemoteStreams returns a snapshot of all current inbound streams.
func (m *Media) RemoteStreams() []RemoteStream {
	return m.receiver.remoteStreams()
}

// OnStream registers a handler invoked when a new remote stream arrives. Returns
// an unsubscribe function.
func (m *Media) OnStream(handler func(RemoteStream)) Unsubscribe {
	return m.receiver.onStream(handler)
}

// OnStreamEnded registers a handler invoked when a remote stream ends (e.g. its
// peer disconnects). Returns an unsubscribe function.
func (m *Media) OnStreamEnded(handler func(RemoteStream)) Unsubscribe {
	return m.receiver.onStreamEnded(handler)
}

// handleFrame routes control-plane frames relevant to media: the media.map
// track↔topic tag (over the control data channel) and topic/peers (over the
// WebSocket).
func (m *Media) handleFrame(f *Frame) {
	switch {
	case f.Header.Resource == "media" && f.Header.Method == "map":
		m.receiver.handleMediaMap(f)
	case f.Header.Resource == "topic" && f.Header.Method == "peers" && f.Header.Topic != "":
		subscribers := []string{}
		if raw, ok := f.Payload["subscribers"].([]any); ok {
			for _, v := range raw {
				if s, ok := v.(string); ok {
					subscribers = append(subscribers, s)
				}
			}
		}
		m.publisher.setTopicSubscribers(f.Header.Topic, subscribers)
	}
}

// handlePeersChange diffs the connected-peer set and drives publisher/receiver
// membership churn (spec §18.3).
func (m *Media) handlePeersChange(peers []RTCPeerInfo) {
	now := make(map[string]bool)
	for _, p := range peers {
		if p.State == RTCConnected {
			now[p.PeerID] = true
		}
	}

	m.mu.Lock()
	var connected, disconnected []string
	for id := range now {
		if !m.connectedPeers[id] {
			connected = append(connected, id)
		}
	}
	for id := range m.connectedPeers {
		if !now[id] {
			disconnected = append(disconnected, id)
		}
	}
	m.connectedPeers = now
	m.mu.Unlock()

	for _, id := range connected {
		m.publisher.onPeerConnected(id)
	}
	for _, id := range disconnected {
		m.publisher.onPeerDisconnected(id)
		m.receiver.onPeerDisconnected(id)
	}
}
