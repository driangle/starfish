package starfish

import "testing"

func mediaMapFrame(from string, tracks []any) *Frame {
	return &Frame{
		Header:  Header{Resource: "media", Method: "map", Kind: "event", From: from},
		Payload: map[string]any{"tracks": tracks},
	}
}

func TestReceiverSurfacesTrackOnChannel(t *testing.T) {
	r := newMediaReceiver()
	streams := r.streams()

	r.handleRemoteTrack("peer-a", &fakeRemoteTrack{id: "t1", kind: "audio"})

	select {
	case rs := <-streams:
		if rs.PeerID != "peer-a" || rs.Track.ID() != "t1" || rs.Track.Kind() != "audio" {
			t.Fatalf("unexpected remote stream: %+v", rs)
		}
		if rs.Topic != "" {
			t.Fatalf("session-scope track should have empty topic, got %q", rs.Topic)
		}
	default:
		t.Fatalf("expected a stream on the streams channel")
	}
}

func TestReceiverTagsFromEarlierMediaMap(t *testing.T) {
	r := newMediaReceiver()
	// media.map arrives before the track (eventual consistency).
	r.handleMediaMap(mediaMapFrame("peer-a", []any{
		map[string]any{"trackId": "t1", "topic": "stage"},
	}))

	var got []RemoteStream
	r.onStream(func(s RemoteStream) { got = append(got, s) })
	r.handleRemoteTrack("peer-a", &fakeRemoteTrack{id: "t1", kind: "video"})

	if len(got) != 1 || got[0].Topic != "stage" {
		t.Fatalf("track should be tagged with topic 'stage', got %+v", got)
	}
}

func TestReceiverRetagsExistingStreamOnLaterMediaMap(t *testing.T) {
	r := newMediaReceiver()

	var emissions []RemoteStream
	r.onStream(func(s RemoteStream) { emissions = append(emissions, s) })

	// Track arrives first, untagged.
	r.handleRemoteTrack("peer-a", &fakeRemoteTrack{id: "t1"})
	// Then media.map assigns a topic.
	r.handleMediaMap(mediaMapFrame("peer-a", []any{
		map[string]any{"trackId": "t1", "topic": "stage"},
	}))

	if len(emissions) != 2 {
		t.Fatalf("expected an initial and a retag emission, got %d", len(emissions))
	}
	if emissions[1].Topic != "stage" {
		t.Fatalf("retag emission should carry the topic, got %q", emissions[1].Topic)
	}
	streams := r.remoteStreams()
	if len(streams) != 1 || streams[0].Topic != "stage" {
		t.Fatalf("snapshot should show the retagged stream, got %+v", streams)
	}
}

func TestReceiverEmitsStreamEndedOnPeerDisconnect(t *testing.T) {
	r := newMediaReceiver()
	r.handleRemoteTrack("peer-a", &fakeRemoteTrack{id: "t1"})
	r.handleRemoteTrack("peer-b", &fakeRemoteTrack{id: "t2"})

	var ended []RemoteStream
	r.onStreamEnded(func(s RemoteStream) { ended = append(ended, s) })

	r.onPeerDisconnected("peer-a")

	if len(ended) != 1 || ended[0].PeerID != "peer-a" {
		t.Fatalf("expected streamended for peer-a, got %+v", ended)
	}
	if got := r.remoteStreams(); len(got) != 1 || got[0].PeerID != "peer-b" {
		t.Fatalf("only peer-b's stream should remain, got %+v", got)
	}
}

func TestReceiverStreamsReplaysExistingStreams(t *testing.T) {
	r := newMediaReceiver()
	r.handleRemoteTrack("peer-a", &fakeRemoteTrack{id: "t1"})

	// A channel created after the track arrived should still replay it.
	select {
	case rs := <-r.streams():
		if rs.Track.ID() != "t1" {
			t.Fatalf("expected replayed stream t1, got %+v", rs)
		}
	default:
		t.Fatalf("streams should replay already-known streams")
	}
}

func TestReceiverIgnoresDuplicateTrack(t *testing.T) {
	r := newMediaReceiver()
	count := 0
	r.onStream(func(RemoteStream) { count++ })

	track := &fakeRemoteTrack{id: "t1"}
	r.handleRemoteTrack("peer-a", track)
	r.handleRemoteTrack("peer-a", track)

	if count != 1 {
		t.Fatalf("duplicate track should surface once, got %d emissions", count)
	}
}
