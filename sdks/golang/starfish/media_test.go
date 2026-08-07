package starfish

import (
	"context"
	"testing"
)

// newTestMedia builds a full Media facade over a fake-backed rtcManager. The
// topicManager has a nil connection: these tests exercise frame routing and
// membership churn, not topic subscribe/unsubscribe (which needs a live socket).
func newTestMedia(session string) (*Media, *rtcManager, *fakeSender, *[]*fakePeerConnection) {
	m, sender, created := newTestRTCManager(session)
	topics := newTopicManager(nil, &idGenerator{}, func() string { return session }, m)
	media := newMedia(m, func() string { return session }, func() string { return "self" }, sender, &idGenerator{}, topics)
	return media, m, sender, created
}

func TestMediaAppliesSharesOnPeerChurn(t *testing.T) {
	media, m, _, created := newTestMedia("s")

	// Share to the session before any peer connects.
	media.Share(context.Background(), &fakeTrackLocal{id: "t"}, ShareOptions{})

	// Connecting a peer drives the RTC peers observable, which the facade maps to
	// the publisher automatically.
	pc := connectPeer(t, m, created, "peer-a")

	if len(pc.addedTracks) != 1 {
		t.Fatalf("share should be applied to peer-a on connect, got %+v", pc.addedTracks)
	}
}

func TestMediaRoutesRemoteTracks(t *testing.T) {
	media, m, _, created := newTestMedia("s")
	pc := connectPeer(t, m, created, "peer-a")

	streams := media.Streams()
	pc.triggerTrack(&fakeRemoteTrack{id: "r1", kind: "video"})

	select {
	case rs := <-streams:
		if rs.PeerID != "peer-a" || rs.Track.ID() != "r1" {
			t.Fatalf("unexpected routed stream: %+v", rs)
		}
	default:
		t.Fatalf("remote track should be routed to the media receiver")
	}
}

func TestMediaHandleFrameRoutesMediaMap(t *testing.T) {
	media, _, _, _ := newTestMedia("s")

	var got []RemoteStream
	media.OnStream(func(s RemoteStream) { got = append(got, s) })

	// media.map first, then the track — the facade should tag it.
	media.handleFrame(mediaMapFrame("peer-a", []any{
		map[string]any{"trackId": "r1", "topic": "stage"},
	}))
	media.receiver.handleRemoteTrack("peer-a", &fakeRemoteTrack{id: "r1"})

	if len(got) != 1 || got[0].Topic != "stage" {
		t.Fatalf("facade should route media.map to tag the stream, got %+v", got)
	}
}

func TestMediaHandleFrameRoutesTopicPeers(t *testing.T) {
	media, m, _, created := newTestMedia("s")
	pc := connectPeer(t, m, created, "peer-a")

	media.Share(context.Background(), &fakeTrackLocal{id: "t"}, ShareOptions{Topic: "stage"})
	if len(pc.addedTracks) != 0 {
		t.Fatalf("topic share should wait for subscribers")
	}

	media.handleFrame(&Frame{
		Header:  Header{Resource: "topic", Method: "peers", Topic: "stage"},
		Payload: map[string]any{"subscribers": []any{"peer-a"}},
	})

	if len(pc.addedTracks) != 1 {
		t.Fatalf("topic/peers should apply the share to the subscriber, got %+v", pc.addedTracks)
	}
}

func TestMediaDisabledWhenRTCOff(t *testing.T) {
	c := NewClient(ClientOptions{})
	if c.Media() != nil {
		t.Fatalf("Media should be nil when RTC is not enabled")
	}
}

func TestMediaEnabledWhenRTCOn(t *testing.T) {
	c := NewClient(ClientOptions{RTC: &RTCOptions{}})
	if c.Media() == nil {
		t.Fatalf("Media should be set when RTC is enabled")
	}
}
