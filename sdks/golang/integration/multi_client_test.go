package integration

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/driangle/starfish/sdks/golang/starfish"
)

// End-to-end conformance for the multi-client feature (protocol §3.5 namespaces,
// §6.1 session instances, §25 rule 10), exercised through the public Go SDK
// against a running server. Isolation is asserted through client-observable
// state (session membership, presence, data) — the SDK runs over the wire and
// cannot inspect server internals.
//
// The authenticator scenario (namespace override / `namespace.forbidden`) needs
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

// --- Namespace isolation ---

func TestNamespaceIsolationSessions(t *testing.T) {
	url := serverURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("iso")
	nsA := uniqueNamespace("a")
	nsB := uniqueNamespace("b")

	a := newClientNS(url, "a", nsA)
	b := newClientNS(url, "b", nsB)
	defer a.Disconnect()
	defer b.Disconnect()

	connectJoin(t, ctx, a, session, &starfish.JoinOptions{Create: true})
	connectJoin(t, ctx, b, session, &starfish.JoinOptions{Create: true})

	if a.Namespace() != nsA {
		t.Fatalf("a namespace = %q, want %q", a.Namespace(), nsA)
	}
	if b.Namespace() != nsB {
		t.Fatalf("b namespace = %q, want %q", b.Namespace(), nsB)
	}
	if got := len(a.Peers()); got != 0 {
		t.Fatalf("a should see no peers across namespaces, saw %d", got)
	}
	if got := len(b.Peers()); got != 0 {
		t.Fatalf("b should see no peers across namespaces, saw %d", got)
	}
}

func TestNamespaceIsolationPresence(t *testing.T) {
	url := serverURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("iso-presence")

	a := newClientNS(url, "a", uniqueNamespace("a"))
	b := newClientNS(url, "b", uniqueNamespace("b"))
	defer a.Disconnect()
	defer b.Disconnect()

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
		t.Fatal("presence leaked across namespaces")
	case <-time.After(500 * time.Millisecond):
		// No cross-namespace presence — expected.
	}
}

func TestNamespaceIsolationData(t *testing.T) {
	url := serverURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("iso-data")

	a := newClientNS(url, "a", uniqueNamespace("a"))
	b := newClientNS(url, "b", uniqueNamespace("b"))
	defer a.Disconnect()
	defer b.Disconnect()

	connectJoin(t, ctx, a, session, &starfish.JoinOptions{Create: true})
	connectJoin(t, ctx, b, session, &starfish.JoinOptions{Create: true})

	if _, err := a.Save(ctx, &starfish.SaveOptions{
		Key: "score", Scope: starfish.ScopeSession, Op: starfish.OpReplace, Data: 42,
	}); err != nil {
		t.Fatalf("save failed: %v", err)
	}

	aRead, err := a.Get(ctx, &starfish.GetOptions{Key: "score", Scope: starfish.ScopeSession})
	if err != nil {
		t.Fatalf("a get failed: %v", err)
	}
	if aRead.Data == nil {
		t.Fatal("a should read back its own data")
	}

	bRead, err := b.Get(ctx, &starfish.GetOptions{Key: "score", Scope: starfish.ScopeSession})
	if err != nil {
		t.Fatalf("b get failed: %v", err)
	}
	if bRead.Data != nil {
		t.Fatalf("b's data store must be isolated, got %v", bRead.Data)
	}
	if bRead.Version != 0 {
		t.Fatalf("b's data version should be 0 (empty), got %d", bRead.Version)
	}
}

// --- Session instances ---

func TestInstancesAreDistinct(t *testing.T) {
	url := serverURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("inst")
	ns := uniqueNamespace("shared")

	a := newClientNS(url, "a", ns)
	b := newClientNS(url, "b", ns)
	defer a.Disconnect()
	defer b.Disconnect()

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
	ns := uniqueNamespace("shared")

	a := newClientNS(url, "a", ns)
	b := newClientNS(url, "b", ns)
	defer a.Disconnect()
	defer b.Disconnect()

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

func TestBackwardsCompatDefaultNamespace(t *testing.T) {
	url := serverURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("compat")

	// Clients that omit namespace and instance behave as "default"/"default".
	a := newClient(url, "a")
	b := newClient(url, "b")
	defer a.Disconnect()
	defer b.Disconnect()

	connectJoin(t, ctx, a, session, &starfish.JoinOptions{Create: true})
	connectJoin(t, ctx, b, session, &starfish.JoinOptions{Create: true})

	if a.Namespace() != "default" {
		t.Fatalf("a namespace = %q, want default", a.Namespace())
	}
	if b.Namespace() != "default" {
		t.Fatalf("b namespace = %q, want default", b.Namespace())
	}
	if !waitForPeer(b, a.ClientID(), 2*time.Second) {
		t.Fatal("b should see a in the default namespace/instance")
	}
	if !waitForPeer(a, b.ClientID(), 2*time.Second) {
		t.Fatal("a should observe b joining the default namespace/instance")
	}
}

// --- Ambiguous instance ---

func TestAmbiguousInstanceRejected(t *testing.T) {
	url := serverURL(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	session := uniqueSession("ambiguous")
	a := newClientNS(url, "a", uniqueNamespace("a"))
	defer a.Disconnect()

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
	var sfErr *starfish.StarfishError
	if !errors.As(err, &sfErr) {
		t.Fatalf("expected StarfishError, got %T: %v", err, err)
	}
	if sfErr.Code != "session.ambiguous_instance" {
		t.Fatalf("expected session.ambiguous_instance, got %q", sfErr.Code)
	}
}
