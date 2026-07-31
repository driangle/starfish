package integration

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/driangle/starfish/sdks/golang/starfish"
)

// poolProject returns a declared Project id (provisioned with a default `auto`
// matchmaking policy) for the policy-based tests, skipping when unset. Provision
// one out-of-band, e.g. against the TypeScript server:
//
//	curl -X POST $BASE/admin/projects -H "Authorization: Bearer $KEY" \
//	  -d '{"id":"gotest-proj","policies":[{"name":"duos","mode":"auto","groupSize":2,"default":true}]}'
//
// then run with STARFISH_POOL_PROJECT=gotest-proj.
func poolProject(t *testing.T) string {
	t.Helper()
	id := os.Getenv("STARFISH_POOL_PROJECT")
	if id == "" {
		t.Skip("STARFISH_POOL_PROJECT not set; skipping policy-based pool test")
	}
	return id
}

// TestPoolAutoMatch enters two clients into the same ad-hoc auto pool, waits for
// both to be matched into one server-minted session, and joins it — the
// matchmaking-precedes-membership flow (§7.9).
func TestPoolAutoMatch(t *testing.T) {
	url := serverURL(t)
	poolName := uniqueSession("pool")

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	clientA := newClient(url, "pool-a")
	clientB := newClient(url, "pool-b")
	if err := clientA.Connect(ctx); err != nil {
		t.Fatalf("connect A: %v", err)
	}
	defer clientA.Disconnect()
	if err := clientB.Connect(ctx); err != nil {
		t.Fatalf("connect B: %v", err)
	}
	defer clientB.Disconnect()

	matchedA := make(chan starfish.PoolMatchedEvent, 1)
	matchedB := make(chan starfish.PoolMatchedEvent, 1)
	clientA.Pool().OnMatched(func(e starfish.PoolMatchedEvent) { matchedA <- e })
	clientB.Pool().OnMatched(func(e starfish.PoolMatchedEvent) { matchedB <- e })

	// First member creates the pool; second triggers the auto-match.
	if _, err := clientA.Pool().Enter(ctx, poolName, &starfish.PoolEnterOptions{
		GroupSize: 2, Mode: starfish.PoolModeAuto, Create: true,
	}); err != nil {
		t.Fatalf("A enter: %v", err)
	}
	if _, err := clientB.Pool().Enter(ctx, poolName, &starfish.PoolEnterOptions{
		GroupSize: 2, Mode: starfish.PoolModeAuto,
	}); err != nil {
		t.Fatalf("B enter: %v", err)
	}

	eventA := awaitMatch(t, ctx, matchedA, "A")
	eventB := awaitMatch(t, ctx, matchedB, "B")

	if eventA.Session == "" || eventA.Session != eventB.Session {
		t.Fatalf("expected both matched into one session, got A=%q B=%q", eventA.Session, eventB.Session)
	}

	// Each peer sees exactly the other member of the group.
	if len(eventA.Peers) != 1 || len(eventB.Peers) != 1 {
		t.Fatalf("expected one peer each, got A=%d B=%d", len(eventA.Peers), len(eventB.Peers))
	}

	// The session is minted at match time but created lazily on first join, so
	// both peers join create-or-join (§7.9).
	if _, err := clientA.Join(ctx, eventA.Session, &starfish.JoinOptions{Create: true}); err != nil {
		t.Fatalf("A join matched session: %v", err)
	}
	if _, err := clientB.Join(ctx, eventB.Session, &starfish.JoinOptions{Create: true}); err != nil {
		t.Fatalf("B join matched session: %v", err)
	}
}

// TestPoolJoinProject exercises the one-call JoinProject convenience (§7.12)
// against a declared Project's default `auto` policy: two clients each connect,
// enter the default policy, match, and land in one shared session — in a single
// call apiece.
func TestPoolJoinProject(t *testing.T) {
	url := serverURL(t)
	project := poolProject(t)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	clientA := newClientProject(url, "join-a", project)
	clientB := newClientProject(url, "join-b", project)
	defer clientA.Disconnect()
	defer clientB.Disconnect()

	resA := make(chan joinOutcome, 1)
	resB := make(chan joinOutcome, 1)
	// Both join concurrently; the second entrant triggers the auto-match.
	go func() { r, err := clientA.JoinProject(ctx, project, nil); resA <- joinOutcome{r, err} }()
	go func() { r, err := clientB.JoinProject(ctx, project, nil); resB <- joinOutcome{r, err} }()

	a := awaitJoin(t, ctx, resA, "A")
	b := awaitJoin(t, ctx, resB, "B")
	if a.err != nil {
		t.Fatalf("A JoinProject: %v", a.err)
	}
	if b.err != nil {
		t.Fatalf("B JoinProject: %v", b.err)
	}
	if len(a.res.Clients) == 0 || len(b.res.Clients) == 0 {
		t.Fatalf("expected a matched-session roster, got A=%v B=%v", a.res.Clients, b.res.Clients)
	}
}

// TestPoolPolicyNotFound verifies a policy error code surfaces as a typed
// *starfish.StarfishError with the exported constant.
func TestPoolPolicyNotFound(t *testing.T) {
	url := serverURL(t)
	project := poolProject(t)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	client := newClientProject(url, "policy-miss", project)
	if err := client.Connect(ctx); err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer client.Disconnect()

	_, err := client.Pool().EnterPolicy(ctx, &starfish.PoolPolicyEnterOptions{Policy: "does-not-exist"})
	var sfErr *starfish.StarfishError
	if !errors.As(err, &sfErr) {
		t.Fatalf("expected *starfish.StarfishError, got %v", err)
	}
	if sfErr.Code != starfish.ErrPoolPolicyNotFound {
		t.Fatalf("code = %q, want %q", sfErr.Code, starfish.ErrPoolPolicyNotFound)
	}
}

// joinOutcome carries a JoinProject result across a goroutine boundary.
type joinOutcome struct {
	res *starfish.JoinResult
	err error
}

func awaitJoin(t *testing.T, ctx context.Context, ch <-chan joinOutcome, label string) joinOutcome {
	t.Helper()
	select {
	case r := <-ch:
		return r
	case <-ctx.Done():
		t.Fatalf("client %s JoinProject never returned: %v", label, ctx.Err())
		return joinOutcome{}
	}
}

func awaitMatch(t *testing.T, ctx context.Context, ch <-chan starfish.PoolMatchedEvent, label string) starfish.PoolMatchedEvent {
	t.Helper()
	select {
	case e := <-ch:
		return e
	case <-ctx.Done():
		t.Fatalf("client %s never matched: %v", label, ctx.Err())
		return starfish.PoolMatchedEvent{}
	}
}
