package starfish

import (
	"context"
	"fmt"
)

// JoinProjectOptions configures a JoinProject call.
type JoinProjectOptions struct {
	// Policy is the declared matchmaking policy name. Empty uses the Project's
	// default policy.
	Policy string
	// Attributes are opaque member attributes used for filtering/matching.
	Attributes map[string]any
}

// joinProject joins a Project and lands in a session in one call (§7.12) — the
// "join a Project, not a Session" ergonomic. It connects (declaring project) if
// not already connected, enters the named policy (or the Project's default policy
// when Policy is empty), waits for the server to match and mint a session, then
// joins it. Returns the session/join result.
//
// It awaits a match, so it is meant for auto policies. Interactive policies
// (claim/mutual/propose/delegated) should use Pool.EnterPolicy plus the explicit
// claim/assign flow.
func joinProject(ctx context.Context, c *Client, project string, opts *JoinProjectOptions) (*JoinResult, error) {
	if c.State() != Connected {
		c.opts.Project = project // declare the Project at handshake (§3.5.1)
		if err := c.Connect(ctx); err != nil {
			return nil, err
		}
	}

	policyOpts := &PoolPolicyEnterOptions{}
	if opts != nil {
		policyOpts.Policy = opts.Policy
		policyOpts.Attributes = opts.Attributes
	}

	event, err := awaitPoolMatch(ctx, c.pool, func() error {
		_, err := c.pool.EnterPolicy(ctx, policyOpts)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("starfish: join project %q: %w", project, err)
	}
	// The server mints the session name at match time but creates the session
	// lazily on first join, so Create makes the join create-or-join: whichever
	// matched peer joins first creates it; the rest join the existing session.
	return c.Join(ctx, event.Session, &JoinOptions{Create: true})
}

// awaitPoolMatch registers a one-shot matched listener *before* running enter, so
// an immediate match isn't missed, then waits for the match or ctx cancellation.
func awaitPoolMatch(ctx context.Context, pool *Pool, enter func() error) (PoolMatchedEvent, error) {
	matched := make(chan PoolMatchedEvent, 1)
	unsubscribe := pool.OnMatched(func(e PoolMatchedEvent) {
		select {
		case matched <- e:
		default:
		}
	})
	defer unsubscribe()

	if err := enter(); err != nil {
		return PoolMatchedEvent{}, err
	}

	select {
	case event := <-matched:
		return event, nil
	case <-ctx.Done():
		return PoolMatchedEvent{}, ctx.Err()
	}
}
