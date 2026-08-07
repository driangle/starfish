// RTC data-plane integration tests. These drive real pion peer connections
// through the server's WebSocket signaling relay, so they are slower than the
// WS-only tests and are skipped unless STARFISH_SERVER_URL is set.
package integration

import (
	"context"
	"testing"
	"time"

	"github.com/driangle/starfish/sdks/golang/starfish"
)

// newRTCClient builds an RTC-enabled test client.
func newRTCClient(url, name string) *starfish.Client {
	return starfish.NewClient(starfish.ClientOptions{
		Server: url,
		Client: &starfish.ClientIdentity{Name: name, Role: "test"},
		RTC:    &starfish.RTCOptions{},
	})
}

// waitFor polls cond until it is true or the deadline elapses.
func waitFor(cond func() bool, timeout time.Duration) bool {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if cond() {
			return true
		}
		time.Sleep(50 * time.Millisecond)
	}
	return cond()
}

// connectedRTCPair connects two RTC-enabled clients, joins them to a session,
// and establishes an RTC connection between them.
func connectedRTCPair(t *testing.T, url string) (a, b *starfish.Client, cleanup func()) {
	t.Helper()
	a = newRTCClient(url, "rtc-a")
	b = newRTCClient(url, "rtc-b")

	// Use a background context for Connect so the connection (and its
	// reconnection monitor) outlives this helper. A short-lived context would
	// be cancelled on return and trigger a spurious reconnect.
	if err := a.Connect(context.Background()); err != nil {
		t.Fatalf("a connect: %v", err)
	}
	if err := b.Connect(context.Background()); err != nil {
		a.Disconnect(context.Background())
		t.Fatalf("b connect: %v", err)
	}
	cleanup = func() {
		a.Disconnect(context.Background())
		b.Disconnect(context.Background())
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("rtc")
	if _, err := a.Join(ctx, session, &starfish.JoinOptions{Create: true}); err != nil {
		cleanup()
		t.Fatalf("a join: %v", err)
	}
	if _, err := b.Join(ctx, session, &starfish.JoinOptions{Create: true}); err != nil {
		cleanup()
		t.Fatalf("b join: %v", err)
	}

	if err := a.RTC().Connect(b.ClientID()); err != nil {
		cleanup()
		t.Fatalf("connect rtc: %v", err)
	}

	ok := waitFor(func() bool {
		return a.RTC().IsPeerConnected(b.ClientID()) && b.RTC().IsPeerConnected(a.ClientID())
	}, 15*time.Second)
	if !ok {
		cleanup()
		t.Fatal("RTC peers did not reach connected state")
	}
	return a, b, cleanup
}

func TestRTCConnectEstablishesPeers(t *testing.T) {
	url := serverURL(t)
	a, b, cleanup := connectedRTCPair(t, url)
	defer cleanup()

	peers := a.RTC().Peers()
	if len(peers) != 1 || peers[0].PeerID != b.ClientID() {
		t.Fatalf("expected one peer (b), got %+v", peers)
	}
	if peers[0].State != starfish.RTCConnected {
		t.Fatalf("peer should be connected, got %q", peers[0].State)
	}
}

func TestRTCControlChannelMessage(t *testing.T) {
	url := serverURL(t)
	a, b, cleanup := connectedRTCPair(t, url)
	defer cleanup()

	// RTC-delivered direct messages arrive as resource "message" (method
	// "send"), so observe them with a resource filter rather than OnMessage.
	received := make(chan *starfish.Frame, 1)
	b.On(starfish.EventFilter{Resource: "message"}, func(f *starfish.Frame) {
		received <- f
	})

	sent := waitFor(func() bool {
		return a.RTC().Send(b.ClientID(), starfish.RTCControlChannel, map[string]any{"msg": "hi"}) == nil
	}, 5*time.Second)
	if !sent {
		t.Fatal("RTCSend never succeeded (channel not open)")
	}

	select {
	case f := <-received:
		if f.Payload["msg"] != "hi" {
			t.Fatalf("unexpected payload: %v", f.Payload)
		}
		if f.Header.Transport != starfish.TransportRTC {
			t.Fatalf("frame should be tagged transport=rtc, got %q", f.Header.Transport)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for RTC control-channel message")
	}
}

func TestRTCPreferTransportRouting(t *testing.T) {
	url := serverURL(t)
	a, b, cleanup := connectedRTCPair(t, url)
	defer cleanup()

	received := make(chan *starfish.Frame, 1)
	b.On(starfish.EventFilter{Resource: "message"}, func(f *starfish.Frame) {
		received <- f
	})

	ctx := context.Background()
	prefer := &starfish.SendOptions{Delivery: &starfish.DeliveryOptions{PreferTransport: "rtc"}}
	sent := waitFor(func() bool {
		return a.Send(ctx, b.ClientID(), map[string]any{"via": "rtc"}, prefer) == nil
	}, 5*time.Second)
	if !sent {
		t.Fatal("prefer-rtc send never succeeded")
	}

	select {
	case f := <-received:
		if f.Payload["via"] != "rtc" {
			t.Fatalf("unexpected payload: %v", f.Payload)
		}
		if f.Header.Transport != starfish.TransportRTC {
			t.Fatalf("prefer-rtc message should arrive over RTC, got transport %q", f.Header.Transport)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for prefer-rtc message")
	}
}

func TestRTCDisconnect(t *testing.T) {
	url := serverURL(t)
	a, b, cleanup := connectedRTCPair(t, url)
	defer cleanup()

	if err := a.RTC().Disconnect(b.ClientID()); err != nil {
		t.Fatalf("disconnect rtc: %v", err)
	}

	gone := waitFor(func() bool {
		return !a.RTC().IsPeerConnected(b.ClientID()) && len(a.RTC().Peers()) == 0
	}, 5*time.Second)
	if !gone {
		t.Fatalf("RTC peer should be torn down, still have %+v", a.RTC().Peers())
	}
}
