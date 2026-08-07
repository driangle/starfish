// WebRTC media-plane integration tests. Two real pion peers connect through the
// server's WebSocket signaling relay, then one shares a media track and the other
// receives it as a RemoteStream. These drive real renegotiation over the rtc
// frames, so they are slower than the WS-only tests and are skipped unless
// STARFISH_SERVER_URL is set.
package integration

import (
	"context"
	"testing"
	"time"

	"github.com/driangle/starfish/sdks/golang/starfish"
	"github.com/pion/webrtc/v4"
	"github.com/pion/webrtc/v4/pkg/media"
)

// shareAudio builds a real pion Opus track, shares it with the given options, and
// feeds it silent samples on a ticker. pion fires the receiver's OnTrack only on
// the first inbound RTP packet, so an unfed track would never be delivered. The
// returned stop function halts the feed; call it via t.Cleanup.
func shareAudio(t *testing.T, c *starfish.Client, id string, opts starfish.ShareOptions) func() {
	t.Helper()
	track, err := webrtc.NewTrackLocalStaticSample(
		webrtc.RTPCodecCapability{MimeType: webrtc.MimeTypeOpus},
		id, "stream-"+id,
	)
	if err != nil {
		t.Fatalf("new track: %v", err)
	}
	c.Media().Share(context.Background(), track, opts)

	done := make(chan struct{})
	go func() {
		ticker := time.NewTicker(20 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				// A minimal Opus silence frame; writes before the track is bound
				// error harmlessly and are ignored.
				_ = track.WriteSample(media.Sample{
					Data:     []byte{0xf8, 0xff, 0xfe},
					Duration: 20 * time.Millisecond,
				})
			}
		}
	}()
	stop := func() { close(done) }
	t.Cleanup(stop)
	return stop
}

func TestMediaTwoPeersExchangeTrackViaEvent(t *testing.T) {
	url := serverURL(t)
	a, b, cleanup := connectedRTCPair(t, url)
	defer cleanup()

	received := make(chan starfish.RemoteStream, 1)
	b.Media().OnStream(func(rs starfish.RemoteStream) { received <- rs })

	shareAudio(t, a, "cam", starfish.ShareOptions{})

	select {
	case rs := <-received:
		if rs.PeerID != a.ClientID() {
			t.Fatalf("expected stream from a (%s), got %q", a.ClientID(), rs.PeerID)
		}
		if rs.Track.Kind() != "audio" {
			t.Fatalf("expected audio track, got %q", rs.Track.Kind())
		}
		// Session scope carries no media topic.
		if rs.Topic != "" {
			t.Fatalf("session-scope stream should have empty topic, got %q", rs.Topic)
		}
		// The raw pion track is reachable for power users.
		if starfish.RawRemoteTrack(rs.Track) == nil {
			t.Fatalf("RawRemoteTrack should expose the underlying pion track")
		}
	case <-time.After(20 * time.Second):
		t.Fatal("timed out waiting for remote track")
	}
}

func TestMediaRemoteDeliveredOnTracksChannel(t *testing.T) {
	url := serverURL(t)
	a, b, cleanup := connectedRTCPair(t, url)
	defer cleanup()

	streams := b.Media().Streams()

	shareAudio(t, a, "mic", starfish.ShareOptions{})

	select {
	case rs := <-streams:
		if rs.PeerID != a.ClientID() || rs.Track.Kind() != "audio" {
			t.Fatalf("unexpected stream on Streams channel: %+v", rs)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("timed out waiting for remote track on Streams channel")
	}
}

func TestMediaRenegotiatesTrackAddedAfterConnect(t *testing.T) {
	url := serverURL(t)
	a, b, cleanup := connectedRTCPair(t, url)
	defer cleanup()

	// First track, then a second one added later — the second forces a
	// renegotiation on the already-established connection (no glare deadlock).
	received := make(chan starfish.RemoteStream, 2)
	b.Media().OnStream(func(rs starfish.RemoteStream) { received <- rs })

	shareAudio(t, a, "first", starfish.ShareOptions{})
	if !waitFor(func() bool { return len(received) >= 1 }, 20*time.Second) {
		t.Fatal("first track was not received")
	}

	shareAudio(t, a, "second", starfish.ShareOptions{})
	if !waitFor(func() bool { return len(received) >= 2 }, 20*time.Second) {
		t.Fatal("second track (post-connection) was not received; renegotiation may have deadlocked")
	}
}
