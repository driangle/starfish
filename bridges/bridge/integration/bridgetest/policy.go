package bridgetest

import (
	"context"
	"testing"
	"time"

	"github.com/driangle/starfish/sdks/golang/starfish"
)

// PolicyPeer is the "other side" of a policy-based bridge run: an SDK client that
// enters the same policy pool as the bridge (via JoinProject) and lands in
// whatever session the server mints. Unlike NewSDKClient, which joins a fixed
// session, this peer awaits a match — so with a groupSize-2 auto policy it pairs
// exactly with the bridge, and awaiting its match proves both landed in one
// server-minted session.
//
// JoinProject blocks until matched, so the join runs on a background goroutine
// started at construction; the test starts the peer first, then the bridge, then
// calls AwaitMatch.
type PolicyPeer struct {
	Client *starfish.Client
	done   chan error
}

// NewPolicyPeer connects a peer and starts it entering the named policy pool,
// registering cleanup. It returns immediately; call AwaitMatch to block until the
// server has paired the peer with the bridge.
func NewPolicyPeer(t *testing.T, ctx context.Context, url, project, policy string) *PolicyPeer {
	t.Helper()
	c := starfish.NewClient(starfish.ClientOptions{
		Server:  url,
		Project: project,
		Client:  &starfish.ClientIdentity{Name: "bridge-policy-peer", Role: "test"},
	})
	p := &PolicyPeer{Client: c, done: make(chan error, 1)}
	go func() {
		_, err := c.JoinProject(ctx, project, &starfish.JoinProjectOptions{Policy: policy})
		p.done <- err
	}()
	t.Cleanup(func() { c.Disconnect(context.Background()) })
	return p
}

// AwaitMatch blocks until the peer has been matched and joined, or fails the
// test. On return the peer shares the minted session with the bridge.
func (p *PolicyPeer) AwaitMatch(t *testing.T) {
	t.Helper()
	select {
	case err := <-p.done:
		if err != nil {
			t.Fatalf("policy peer join: %v", err)
		}
	case <-time.After(15 * time.Second):
		t.Fatal("policy peer never matched (no bridge entered the pool?)")
	}
}
