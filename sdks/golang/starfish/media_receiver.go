package starfish

import "sync"

// mediaReceiver is the inbound side of the media plane (spec §18.4). It surfaces
// remote tracks as RemoteStream{PeerID, Topic, Track}, tags them from the
// media.map control frame (which may arrive before or after the track — eventual
// consistency), and exposes both a channel (streams) and event callbacks.
//
// Streams are correlated by track id: pion preserves the publisher's track id in
// the SDP msid, so the id observed on the inbound TrackRemote matches the id the
// publisher advertised in media.map.

// streamChannelBuffer bounds each streams() channel so a slow consumer cannot
// block the RTC callback goroutine; excess streams for that consumer are dropped.
const streamChannelBuffer = 32

func streamKey(peerID, trackID string) string { return peerID + "::" + trackID }

type mediaReceiver struct {
	mu sync.Mutex

	// trackTopics maps peerID → trackID → topic, from inbound media.map.
	trackTopics map[string]map[string]string
	// remote maps "peerID::trackID" → the surfaced stream.
	remote map[string]*RemoteStream

	channels map[uint64]chan RemoteStream
	nextCh   uint64

	streamHandlers map[uint64]func(RemoteStream)
	endedHandlers  map[uint64]func(RemoteStream)
	nextHandler    uint64
}

func newMediaReceiver() *mediaReceiver {
	return &mediaReceiver{
		trackTopics:    map[string]map[string]string{},
		remote:         map[string]*RemoteStream{},
		channels:       map[uint64]chan RemoteStream{},
		streamHandlers: map[uint64]func(RemoteStream){},
		endedHandlers:  map[uint64]func(RemoteStream){},
	}
}

// handleRemoteTrack surfaces a newly arrived inbound track, tagging it with any
// topic already known from media.map.
func (r *mediaReceiver) handleRemoteTrack(peerID string, track RemoteTrack) {
	key := streamKey(peerID, track.ID())

	r.mu.Lock()
	if _, exists := r.remote[key]; exists {
		r.mu.Unlock()
		return // already surfaced
	}
	topic := r.trackTopics[peerID][track.ID()]
	stream := &RemoteStream{PeerID: peerID, Topic: topic, Track: track}
	r.remote[key] = stream
	value := *stream
	channels := r.snapshotChannels()
	handlers := r.snapshotStreamHandlers()
	r.mu.Unlock()

	for _, ch := range channels {
		trySend(ch, value)
	}
	for _, h := range handlers {
		h(value)
	}
}

// handleMediaMap applies a media.map control frame: record tags and retag any
// already-surfaced streams (§18.4).
func (r *mediaReceiver) handleMediaMap(frame *Frame) {
	peerID := frame.Header.From
	if peerID == "" {
		return
	}
	rawTracks, _ := frame.Payload["tracks"].([]any)

	r.mu.Lock()
	topics := r.trackTopics[peerID]
	if topics == nil {
		topics = map[string]string{}
		r.trackTopics[peerID] = topics
	}
	var retagged []RemoteStream
	for _, raw := range rawTracks {
		entry, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		trackID, _ := entry["trackId"].(string)
		if trackID == "" {
			continue
		}
		topic, _ := entry["topic"].(string) // absent/null → "" (session/audience)
		topics[trackID] = topic

		if stream, ok := r.remote[streamKey(peerID, trackID)]; ok && stream.Topic != topic {
			stream.Topic = topic
			retagged = append(retagged, *stream)
		}
	}
	handlers := r.snapshotStreamHandlers()
	r.mu.Unlock()

	// Re-emit retagged streams so subscribers observe the corrected topic.
	for _, s := range retagged {
		for _, h := range handlers {
			h(s)
		}
	}
}

// onPeerDisconnected drops all of a departed peer's streams, emitting streamended.
func (r *mediaReceiver) onPeerDisconnected(peerID string) {
	r.mu.Lock()
	var ended []RemoteStream
	for key, stream := range r.remote {
		if stream.PeerID == peerID {
			ended = append(ended, *stream)
			delete(r.remote, key)
		}
	}
	delete(r.trackTopics, peerID)
	handlers := r.snapshotEndedHandlers()
	r.mu.Unlock()

	for _, s := range ended {
		for _, h := range handlers {
			h(s)
		}
	}
}

// streams returns a channel that yields remote streams: those already known, then
// each new one as it arrives. Each call returns an independent channel. Delivery
// is buffered (streamChannelBuffer) and lossy for slow consumers; see Media.Streams.
func (r *mediaReceiver) streams() <-chan RemoteStream {
	ch := make(chan RemoteStream, streamChannelBuffer)
	r.mu.Lock()
	for _, stream := range r.remote {
		trySend(ch, *stream)
	}
	id := r.nextCh
	r.nextCh++
	r.channels[id] = ch
	r.mu.Unlock()
	return ch
}

// remoteStreams returns a snapshot of all current inbound streams.
func (r *mediaReceiver) remoteStreams() []RemoteStream {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]RemoteStream, 0, len(r.remote))
	for _, stream := range r.remote {
		out = append(out, *stream)
	}
	return out
}

// onStream registers a handler for new inbound streams. Returns an unsubscribe.
func (r *mediaReceiver) onStream(h func(RemoteStream)) Unsubscribe {
	return r.register(r.streamHandlers, h)
}

// onStreamEnded registers a handler for streams that end. Returns an unsubscribe.
func (r *mediaReceiver) onStreamEnded(h func(RemoteStream)) Unsubscribe {
	return r.register(r.endedHandlers, h)
}

// --- internals ---

func (r *mediaReceiver) register(set map[uint64]func(RemoteStream), h func(RemoteStream)) Unsubscribe {
	r.mu.Lock()
	id := r.nextHandler
	r.nextHandler++
	set[id] = h
	r.mu.Unlock()
	return func() {
		r.mu.Lock()
		delete(set, id)
		r.mu.Unlock()
	}
}

func (r *mediaReceiver) snapshotChannels() []chan RemoteStream {
	out := make([]chan RemoteStream, 0, len(r.channels))
	for _, ch := range r.channels {
		out = append(out, ch)
	}
	return out
}

func (r *mediaReceiver) snapshotStreamHandlers() []func(RemoteStream) {
	out := make([]func(RemoteStream), 0, len(r.streamHandlers))
	for _, h := range r.streamHandlers {
		out = append(out, h)
	}
	return out
}

func (r *mediaReceiver) snapshotEndedHandlers() []func(RemoteStream) {
	out := make([]func(RemoteStream), 0, len(r.endedHandlers))
	for _, h := range r.endedHandlers {
		out = append(out, h)
	}
	return out
}

// trySend delivers on a buffered channel without blocking; a full channel drops.
func trySend(ch chan RemoteStream, s RemoteStream) {
	select {
	case ch <- s:
	default:
	}
}
