// Package bridgetest is the shared harness for the bridge's end-to-end
// integration tests. Each connector (midi, and later osc, mqtt, …) has its own
// test package that supplies a fake device and drives the real connector
// through this harness against a running Starfish server.
//
// The suites are guarded by STARFISH_SERVER_URL so a plain `go test ./...` (with
// no server) skips them cleanly. Set it to enable, e.g. ws://localhost:4080/starfish.
package bridgetest

import (
	"context"
	"fmt"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"github.com/driangle/starfish/bridges/bridge/bridge"
	"github.com/driangle/starfish/sdks/golang/starfish"
)

// ServerURL returns the server to test against, skipping the test when unset.
func ServerURL(t *testing.T) string {
	t.Helper()
	url := os.Getenv("STARFISH_SERVER_URL")
	if url == "" {
		t.Skip("STARFISH_SERVER_URL not set; skipping bridge integration test")
	}
	return url
}

var sessionCounter int64

// UniqueSession returns a session name unlikely to collide across tests or runs
// against a long-lived server.
func UniqueSession(prefix string) string {
	n := atomic.AddInt64(&sessionCounter, 1)
	return fmt.Sprintf("bridge-%s-%d-%d", prefix, time.Now().UnixMilli(), n)
}

// NewSDKClient connects a real SDK client and joins the session — the "other
// side" of the bridge that publishes to or observes the topic.
func NewSDKClient(t *testing.T, ctx context.Context, url, session string) *starfish.Client {
	t.Helper()
	c := starfish.NewClient(starfish.ClientOptions{
		Server: url,
		Client: &starfish.ClientIdentity{Name: "bridge-test-peer", Role: "test"},
	})
	if err := c.Connect(ctx); err != nil {
		t.Fatalf("peer connect: %v", err)
	}
	if _, err := c.Join(ctx, session, &starfish.JoinOptions{Create: true}); err != nil {
		c.Disconnect(context.Background())
		t.Fatalf("peer join: %v", err)
	}
	t.Cleanup(func() { c.Disconnect(context.Background()) })
	return c
}

// MapFlags is a bridge.Flags backed by a plain map, for supplying a connector's
// flags (e.g. {"device": "Fake"}) in tests.
type MapFlags map[string]string

func (f MapFlags) String(name string) string { return f[name] }
func (MapFlags) Bool(string) bool            { return false }

// Run describes one connector run under test: where to connect, which direction,
// the connector's flags, and the connector itself (built with a fake driver).
//
// A run lands either in a fixed session (Session set) or via a matchmaking
// policy (Session empty, Project + Policy set) — mirroring the bridge's two
// --session / --policy landing paths. The policy path blocks until the server
// matches, so a peer must be entering the same pool concurrently (see
// NewPolicyPeer).
type Run struct {
	URL       string
	Project   string // project to connect under; empty is the default project
	Session   string // fixed session to join; empty selects the policy path
	Policy    string // matchmaking policy to join when Session is empty
	Topic     string
	Direction bridge.Direction
	Flags     bridge.Flags
	Connector bridge.Connector
}

// StartConnector connects a bridge to the server and starts the connector,
// registering cleanup. It returns once wiring is done.
func StartConnector(t *testing.T, ctx context.Context, run Run) {
	t.Helper()
	br, err := bridge.Connect(ctx, bridge.CommonConfig{
		Server: run.URL, Project: run.Project, Session: run.Session, Policy: run.Policy,
		Topic: run.Topic, CreateSession: true,
		Connector: run.Connector.Name(), Direction: run.Direction,
	})
	if err != nil {
		t.Fatalf("bridge connect: %v", err)
	}
	rc := bridge.RunContext{
		Direction: run.Direction,
		Flags:     run.Flags,
		Bridge:    br,
		Logger:    discardLogger(),
	}
	if err := run.Connector.Start(ctx, rc); err != nil {
		br.Close()
		t.Fatalf("connector start: %v", err)
	}
	t.Cleanup(func() {
		stopCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = run.Connector.Stop(stopCtx)
		br.Close()
	})
}

// Settle waits for a subscription to propagate before the first message.
func Settle() { time.Sleep(250 * time.Millisecond) }

// WaitFor polls fn until it is true or a timeout elapses.
func WaitFor(t *testing.T, what string, fn func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if fn() {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %s", what)
}
