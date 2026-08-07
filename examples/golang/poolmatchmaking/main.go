// Pool Matchmaking Example
// ------------------------
// Demonstrates: joining a *declared* Project by matchmaking policy name instead
// of creating a pool client-side.
//
// The flow is provision-then-join:
//
//  1. Provision (out-of-band, one time): a declared Project named
//     "starfish-matchmaking" owns a named "auto" matchmaking policy, "duos"
//     (groupSize 2). Clients never create the pool -- they join the policy the
//     Project already declares.
//  2. Join by policy: each client calls
//     JoinProject(ctx, "starfish-matchmaking", &JoinProjectOptions{Policy: "duos"}).
//     This connects (declaring the Project), enters the "duos" policy, awaits
//     the server-minted match, and joins the resulting session -- all in one
//     call. The first client waits; the second triggers the auto-match, and
//     both land in the same session.
//
// Two clients join concurrently here so the second one completes the pair. Once
// matched, they exchange a pub/sub message to prove they share a session.
//
// Run:      go run ./poolmatchmaking
// Requires: a Starfish server started with a management key so the admin API is
//
//	served on :8080 (`-mgmt-key <key>`), and the example Project
//	provisioned against it via `../../scripts/provision-example-project.sh`.
//	Point at a different server with STARFISH_SERVER_URL.
package main

import (
	"context"
	"log"
	"time"

	"github.com/driangle/starfish/examples/golang/internal/common"
	"github.com/driangle/starfish/sdks/golang/starfish"
)

const (
	project = "starfish-matchmaking"
	policy  = "duos"
	topic   = "duos-chat"
)

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	alice := common.NewClientForProject("alice", project)
	bob := common.NewClientForProject("bob", project)
	defer alice.Disconnect(context.Background())
	defer bob.Disconnect(context.Background())

	// Capture the matched session name for each client so we can confirm they
	// were matched into the *same* session. The matched event carries the
	// server-minted session name; JoinProject joins it for us.
	aliceSession := captureMatchedSession(alice)
	bobSession := captureMatchedSession(bob)

	// Both clients join the "duos" policy concurrently. With groupSize 2, the
	// first to enter waits and the second triggers the match; both then land in
	// the minted session. JoinProject blocks until its client has joined.
	log.Printf("both clients joining project %q via policy %q...", project, policy)
	type joinOutcome struct {
		who    string
		result *starfish.JoinResult
		err    error
	}
	outcomes := make(chan joinOutcome, 2)
	join := func(who string, c *starfish.Client) {
		result, err := c.JoinProject(ctx, project, &starfish.JoinProjectOptions{Policy: policy})
		outcomes <- joinOutcome{who: who, result: result, err: err}
	}
	go join("alice", alice)
	go join("bob", bob)

	for i := 0; i < 2; i++ {
		o := <-outcomes
		if o.err != nil {
			log.Fatalf("%s: join project failed: %v", o.who, o.err)
		}
		log.Printf("%s matched and joined a session with %d client(s) present", o.who, len(o.result.Clients))
	}

	// Both JoinProject calls returned, so both matched events have fired.
	log.Printf("alice matched into session %q", <-aliceSession)
	matchedSession := <-bobSession
	log.Printf("bob matched into session %q", matchedSession)

	// Exchange a pub/sub message to prove the pair shares a session. Bob
	// subscribes; Alice publishes.
	bob.On(
		starfish.EventFilter{Resource: "topic", Method: "message", Topic: topic},
		func(f *starfish.Frame) {
			log.Printf("[bob recv from %s] %v", f.Header.From, f.Payload["text"])
		},
	)
	if err := bob.Subscribe(ctx, topic); err != nil {
		log.Fatalf("bob subscribe failed: %v", err)
	}
	time.Sleep(200 * time.Millisecond)

	log.Println("alice publishing to the shared session...")
	if err := alice.Publish(ctx, topic, map[string]any{"text": "Hi teammate!"}, nil); err != nil {
		log.Fatalf("alice publish failed: %v", err)
	}
	time.Sleep(300 * time.Millisecond)

	log.Println("done.")
}

// captureMatchedSession registers a one-shot pool matched listener on the client
// and returns a channel that yields the matched session name. JoinProject also
// consumes matched events, but every listener receives a copy, so this observes
// the same match without interfering.
func captureMatchedSession(c *starfish.Client) <-chan string {
	session := make(chan string, 1)
	c.Pool().OnMatched(func(e starfish.PoolMatchedEvent) {
		select {
		case session <- e.Session:
		default:
		}
	})
	return session
}
