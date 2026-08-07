package starfish

import (
	"context"
	"testing"
)

// newTestMediaPublisher builds a publisher over a fake-backed rtcManager. The
// returned fakeSender captures WS frames (offers, topic register); media.map
// frames land on the peers' fake data channels.
func newTestMediaPublisher(session string) (*mediaPublisher, *rtcManager, *fakeSender, *[]*fakePeerConnection) {
	m, sender, created := newTestRTCManager(session)
	pub := newMediaPublisher(m, func() string { return session }, func() string { return "self" }, sender, &idGenerator{})
	return pub, m, sender, created
}

// connectPeer connects a peer and drives it to the connected state, returning its
// fake peer connection.
func connectPeer(t *testing.T, m *rtcManager, created *[]*fakePeerConnection, peerID string) *fakePeerConnection {
	t.Helper()
	before := len(*created)
	if err := m.connect(peerID, nil); err != nil {
		t.Fatalf("connect %s: %v", peerID, err)
	}
	pc := (*created)[before]
	pc.triggerState("connected")
	return pc
}

// controlChannel returns a peer connection's control data channel.
func controlChannel(pc *fakePeerConnection) *fakeDataChannel {
	for _, dc := range pc.dataChannels {
		if dc.label == RTCControlChannel {
			return dc
		}
	}
	return nil
}

func TestShareSessionScopeAppliesToConnectedPeers(t *testing.T) {
	pub, m, sender, created := newTestMediaPublisher("s")
	pc := connectPeer(t, m, created, "peer-a")

	offersBefore := len(sender.byMethod("rtc", "offer"))
	track := &fakeTrackLocal{id: "track-1"}
	p := pub.share(context.Background(), track, resolvedScope{kind: scopeSession})

	if len(pc.addedTracks) != 1 || pc.addedTracks[0].ID() != "track-1" {
		t.Fatalf("track should be added to the connected peer, got %+v", pc.addedTracks)
	}
	if _, has := p.st.senders["peer-a"]; !has {
		t.Fatalf("publication should record a sender for peer-a")
	}
	// A renegotiation offer follows the track add.
	if got := len(sender.byMethod("rtc", "offer")); got != offersBefore+1 {
		t.Fatalf("expected one renegotiation offer, got %d new", got-offersBefore)
	}
	// media.map is sent over the control channel.
	ctrl := controlChannel(pc)
	if ctrl == nil || len(ctrl.sent) == 0 {
		t.Fatalf("media.map should be sent over the control channel")
	}
}

func TestShareSessionScopeAppliesToLateJoiningPeer(t *testing.T) {
	pub, m, _, created := newTestMediaPublisher("s")

	track := &fakeTrackLocal{id: "track-1"}
	pub.share(context.Background(), track, resolvedScope{kind: scopeSession}) // no peers yet

	pc := connectPeer(t, m, created, "peer-a")
	pub.onPeerConnected("peer-a")

	if len(pc.addedTracks) != 1 {
		t.Fatalf("track should be added when the peer joins, got %+v", pc.addedTracks)
	}
}

func TestShareAudienceScopeTargetsOnlyListedPeers(t *testing.T) {
	pub, m, _, created := newTestMediaPublisher("s")
	pcA := connectPeer(t, m, created, "peer-a")
	pcB := connectPeer(t, m, created, "peer-b")

	pub.share(context.Background(), &fakeTrackLocal{id: "t"}, resolvedScope{kind: scopeAudience, to: []string{"peer-a"}})

	if len(pcA.addedTracks) != 1 {
		t.Fatalf("peer-a (in audience) should receive the track")
	}
	if len(pcB.addedTracks) != 0 {
		t.Fatalf("peer-b (not in audience) should not receive the track")
	}
}

func TestShareAudienceOpensConnectionToUnconnectedPeer(t *testing.T) {
	pub, m, sender, _ := newTestMediaPublisher("s")

	pub.share(context.Background(), &fakeTrackLocal{id: "t"}, resolvedScope{kind: scopeAudience, to: []string{"peer-c"}})

	if !m.hasPeer("peer-c") {
		t.Fatalf("share should open a connection to the unconnected audience peer")
	}
	if len(sender.byMethod("rtc", "connect")) != 1 {
		t.Fatalf("expected an rtc/connect for peer-c")
	}
}

func TestShareTopicScopeResolvesSubscribers(t *testing.T) {
	pub, m, sender, created := newTestMediaPublisher("s")
	pc := connectPeer(t, m, created, "peer-a")

	pub.share(context.Background(), &fakeTrackLocal{id: "t"}, resolvedScope{kind: scopeTopic, topic: "stage"})
	// No subscribers known yet → not applied, but publisher interest is registered.
	if len(pc.addedTracks) != 0 {
		t.Fatalf("topic track should not apply before subscribers are known")
	}
	if len(sender.byMethod("topic", "register")) != 1 {
		t.Fatalf("expected a topic/register for publisher interest")
	}

	pub.setTopicSubscribers("stage", []string{"peer-a"})
	if len(pc.addedTracks) != 1 {
		t.Fatalf("track should apply once peer-a subscribes, got %+v", pc.addedTracks)
	}

	// Subscriber leaves → track is removed.
	pub.setTopicSubscribers("stage", []string{})
	if len(pc.removedSenders) != 1 {
		t.Fatalf("track should be removed when the subscriber leaves")
	}
}

func TestPublicationSetEnabledMutesAndUnmutes(t *testing.T) {
	pub, m, _, created := newTestMediaPublisher("s")
	pc := connectPeer(t, m, created, "peer-a")
	track := &fakeTrackLocal{id: "t"}
	p := pub.share(context.Background(), track, resolvedScope{kind: scopeSession})
	_ = pc

	fs := p.st.senders["peer-a"].(*fakeRTPSender)

	p.SetEnabled(false)
	if fs.track != nil {
		t.Fatalf("muting should replace the track with nil")
	}
	p.SetEnabled(true)
	if fs.track == nil || fs.track.ID() != "t" {
		t.Fatalf("unmuting should restore the original track")
	}
}

func TestPublicationReplaceTrack(t *testing.T) {
	pub, m, _, created := newTestMediaPublisher("s")
	pc := connectPeer(t, m, created, "peer-a")
	p := pub.share(context.Background(), &fakeTrackLocal{id: "old"}, resolvedScope{kind: scopeSession})
	fs := p.st.senders["peer-a"].(*fakeRTPSender)

	if err := p.ReplaceTrack(&fakeTrackLocal{id: "new"}); err != nil {
		t.Fatalf("replace: %v", err)
	}
	if fs.track == nil || fs.track.ID() != "new" {
		t.Fatalf("sender should carry the new track")
	}
	if p.st.track.ID() != "new" {
		t.Fatalf("publication should record the new track")
	}
	_ = pc
}

func TestPublicationStopDetachesAndRemoves(t *testing.T) {
	pub, m, sender, created := newTestMediaPublisher("s")
	pc := connectPeer(t, m, created, "peer-a")
	p := pub.share(context.Background(), &fakeTrackLocal{id: "t"}, resolvedScope{kind: scopeSession})

	offersBefore := len(sender.byMethod("rtc", "offer"))
	p.Stop()

	if len(pc.removedSenders) != 1 {
		t.Fatalf("stop should remove the sender from the peer")
	}
	if _, has := pub.publications[p.st.id]; has {
		t.Fatalf("publication should be dropped after stop")
	}
	if got := len(sender.byMethod("rtc", "offer")); got != offersBefore+1 {
		t.Fatalf("stop should trigger a renegotiation offer")
	}
}

func TestMediaMapCarriesTrackAndTopic(t *testing.T) {
	pub, m, _, created := newTestMediaPublisher("s")
	pc := connectPeer(t, m, created, "peer-a")
	pub.setTopicSubscribers("stage", []string{"peer-a"})

	pub.share(context.Background(), &fakeTrackLocal{id: "track-9"}, resolvedScope{kind: scopeTopic, topic: "stage"})

	ctrl := controlChannel(pc)
	if ctrl == nil || len(ctrl.sent) == 0 {
		t.Fatalf("expected a media.map frame on the control channel")
	}
	frame, err := unmarshalFrame(ctrl.sent[len(ctrl.sent)-1])
	if err != nil {
		t.Fatalf("unmarshal media.map: %v", err)
	}
	if frame.Header.Resource != "media" || frame.Header.Method != "map" {
		t.Fatalf("expected media/map frame, got %s/%s", frame.Header.Resource, frame.Header.Method)
	}
	tracks, _ := frame.Payload["tracks"].([]any)
	if len(tracks) != 1 {
		t.Fatalf("expected one track entry, got %v", tracks)
	}
	entry := tracks[0].(map[string]any)
	if entry["trackId"] != "track-9" {
		t.Fatalf("unexpected trackId: %v", entry["trackId"])
	}
	if entry["topic"] != "stage" {
		t.Fatalf("expected topic 'stage', got %v", entry["topic"])
	}
}

func TestResolveScope(t *testing.T) {
	if s := resolveScope(ShareOptions{}); s.kind != scopeSession {
		t.Fatalf("zero options → session, got %q", s.kind)
	}
	if s := resolveScope(ShareOptions{To: []string{"a"}}); s.kind != scopeAudience || len(s.to) != 1 {
		t.Fatalf("To → audience, got %+v", s)
	}
	// Topic takes precedence over To.
	if s := resolveScope(ShareOptions{To: []string{"a"}, Topic: "x"}); s.kind != scopeTopic || s.topic != "x" {
		t.Fatalf("Topic → topic scope, got %+v", s)
	}
}
