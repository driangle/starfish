package integration

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/driangle/starfish/sdks/golang/starfish"
)

// End-to-end conformance for the multi-client feature (protocol §3.5 Projects,
// §6.1 session instances, §25 rule 10), exercised through the public Go SDK
// against a running server. Isolation is asserted through client-observable
// state (session membership, presence, data) — the SDK runs over the wire and
// cannot inspect server internals.
//
// The authenticator scenario (Project override / `project.forbidden`) needs
// a server configured with a custom authenticator and is covered by the server
// unit tests (servers/golang/starfish/multi_client_test.go). Pool isolation is
// likewise covered server-side: the Go SDK has no pool client API.

// connectJoin connects a client and joins a session, failing the test on error.
func connectJoin(t *testing.T, ctx context.Context, c *starfish.Client, session string, opts *starfish.JoinOptions) {
	t.Helper()
	if err := c.Connect(ctx); err != nil {
		t.Fatalf("connect failed: %v", err)
	}
	if _, err := c.Join(ctx, session, opts); err != nil {
		t.Fatalf("join failed: %v", err)
	}
}

// waitForPeer polls until `c` observes a peer with the given ID, or times out.
func waitForPeer(c *starfish.Client, peerID string, timeout time.Duration) bool {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		for _, p := range c.Peers() {
			if p.ID == peerID {
				return true
			}
		}
		time.Sleep(25 * time.Millisecond)
	}
	return false
}

// --- Project isolation ---

func TestProjectIsolationSessions(t *testing.T) {
	url := serverURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("iso")
	projA := uniqueProject("a")
	projB := uniqueProject("b")

	a := newClientProject(url, "a", projA)
	b := newClientProject(url, "b", projB)
	defer a.Disconnect(context.Background())
	defer b.Disconnect(context.Background())

	connectJoin(t, ctx, a, session, &starfish.JoinOptions{Create: true})
	connectJoin(t, ctx, b, session, &starfish.JoinOptions{Create: true})

	if a.Project() != projA {
		t.Fatalf("a project = %q, want %q", a.Project(), projA)
	}
	if b.Project() != projB {
		t.Fatalf("b project = %q, want %q", b.Project(), projB)
	}
	if got := len(a.Peers()); got != 0 {
		t.Fatalf("a should see no peers across Projects, saw %d", got)
	}
	if got := len(b.Peers()); got != 0 {
		t.Fatalf("b should see no peers across Projects, saw %d", got)
	}
}

func TestProjectIsolationPresence(t *testing.T) {
	url := serverURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("iso-presence")

	a := newClientProject(url, "a", uniqueProject("a"))
	b := newClientProject(url, "b", uniqueProject("b"))
	defer a.Disconnect(context.Background())
	defer b.Disconnect(context.Background())

	connectJoin(t, ctx, a, session, &starfish.JoinOptions{Create: true})
	connectJoin(t, ctx, b, session, &starfish.JoinOptions{Create: true})

	leaked := make(chan struct{}, 1)
	b.OnPresence(func(f *starfish.Frame) {
		if f.Header.From == a.ClientID() {
			leaked <- struct{}{}
		}
	})

	if err := a.SetPresence(ctx, map[string]any{"status": "ready"}); err != nil {
		t.Fatalf("set presence failed: %v", err)
	}

	select {
	case <-leaked:
		t.Fatal("presence leaked across Projects")
	case <-time.After(500 * time.Millisecond):
		// No cross-Project presence — expected.
	}
}

func TestProjectIsolationState(t *testing.T) {
	url := serverURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("iso-state")

	a := newClientProject(url, "a", uniqueProject("a"))
	b := newClientProject(url, "b", uniqueProject("b"))
	defer a.Disconnect(context.Background())
	defer b.Disconnect(context.Background())

	connectJoin(t, ctx, a, session, &starfish.JoinOptions{Create: true})
	connectJoin(t, ctx, b, session, &starfish.JoinOptions{Create: true})

	if _, err := a.Set(ctx, &starfish.SetOptions{
		Key: "score", Scope: starfish.ScopeSession, Op: starfish.OpReplace, Value: 42,
	}); err != nil {
		t.Fatalf("set failed: %v", err)
	}

	aRead, err := a.Get(ctx, &starfish.GetOptions{Key: "score", Scope: starfish.ScopeSession})
	if err != nil {
		t.Fatalf("a get failed: %v", err)
	}
	if aRead.Value == nil {
		t.Fatal("a should read back its own value")
	}

	bRead, err := b.Get(ctx, &starfish.GetOptions{Key: "score", Scope: starfish.ScopeSession})
	if err != nil {
		t.Fatalf("b get failed: %v", err)
	}
	if bRead.Value != nil {
		t.Fatalf("b's state store must be isolated, got %v", bRead.Value)
	}
	if bRead.Version != 0 {
		t.Fatalf("b's state version should be 0 (empty), got %d", bRead.Version)
	}
}

// --- Session instances ---

func TestInstancesAreDistinct(t *testing.T) {
	url := serverURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("inst")
	proj := uniqueProject("shared")

	a := newClientProject(url, "a", proj)
	b := newClientProject(url, "b", proj)
	defer a.Disconnect(context.Background())
	defer b.Disconnect(context.Background())

	connectJoin(t, ctx, a, session, &starfish.JoinOptions{Create: true, Instance: "monday"})
	connectJoin(t, ctx, b, session, &starfish.JoinOptions{Create: true, Instance: "tuesday"})

	if got := len(a.Peers()); got != 0 {
		t.Fatalf("monday instance should see no peers, saw %d", got)
	}
	if got := len(b.Peers()); got != 0 {
		t.Fatalf("tuesday instance should see no peers, saw %d", got)
	}
}

func TestSameInstanceMerges(t *testing.T) {
	url := serverURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("inst-merge")
	proj := uniqueProject("shared")

	a := newClientProject(url, "a", proj)
	b := newClientProject(url, "b", proj)
	defer a.Disconnect(context.Background())
	defer b.Disconnect(context.Background())

	connectJoin(t, ctx, a, session, &starfish.JoinOptions{Create: true, Instance: "monday"})
	connectJoin(t, ctx, b, session, &starfish.JoinOptions{Create: true, Instance: "monday"})

	// B sees A immediately from the join response.
	if !waitForPeer(b, a.ClientID(), 2*time.Second) {
		t.Fatal("b should see a in the shared instance")
	}
	// A observes B connecting into the shared instance.
	if !waitForPeer(a, b.ClientID(), 2*time.Second) {
		t.Fatal("a should observe b joining the shared instance")
	}
}

// --- Backwards compatibility ---

func TestBackwardsCompatDefaultProject(t *testing.T) {
	url := serverURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("compat")

	// Clients that omit project and instance behave as "default"/"default".
	a := newClient(url, "a")
	b := newClient(url, "b")
	defer a.Disconnect(context.Background())
	defer b.Disconnect(context.Background())

	connectJoin(t, ctx, a, session, &starfish.JoinOptions{Create: true})
	connectJoin(t, ctx, b, session, &starfish.JoinOptions{Create: true})

	if a.Project() != "default" {
		t.Fatalf("a project = %q, want default", a.Project())
	}
	if b.Project() != "default" {
		t.Fatalf("b project = %q, want default", b.Project())
	}
	if !waitForPeer(b, a.ClientID(), 2*time.Second) {
		t.Fatal("b should see a in the default Project/instance")
	}
	if !waitForPeer(a, b.ClientID(), 2*time.Second) {
		t.Fatal("a should observe b joining the default Project/instance")
	}
}

// --- Ambiguous instance ---

func TestAmbiguousInstanceRejected(t *testing.T) {
	url := serverURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("ambiguous")
	a := newClientProject(url, "a", uniqueProject("a"))
	defer a.Disconnect(context.Background())

	if err := a.Connect(ctx); err != nil {
		t.Fatalf("connect failed: %v", err)
	}
	if _, err := a.Join(ctx, session, &starfish.JoinOptions{Create: true, Instance: "monday"}); err != nil {
		t.Fatalf("first join failed: %v", err)
	}

	_, err := a.Join(ctx, session, &starfish.JoinOptions{Create: true, Instance: "tuesday"})
	if err == nil {
		t.Fatal("expected ambiguous instance to be rejected")
	}
	var sfErr *starfish.Error
	if !errors.As(err, &sfErr) {
		t.Fatalf("expected *starfish.Error, got %T: %v", err, err)
	}
	if sfErr.Code != "session.ambiguous_instance" {
		t.Fatalf("expected session.ambiguous_instance, got %q", sfErr.Code)
	}
}
