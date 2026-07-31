package starfish

import (
	"context"
	"errors"
	"testing"
	"time"
)

// TestAwaitPoolMatch_ReturnsMatchAfterEnter covers the common path: enter
// succeeds, then the server delivers a matched event which resolves the wait.
func TestAwaitPoolMatch_ReturnsMatchAfterEnter(t *testing.T) {
	pool, _ := newTestPool(enterResponse(map[string]any{"pool": "duos"}))

	event, err := awaitPoolMatch(ctx(), pool, func() error {
		if _, err := pool.EnterPolicy(ctx(), &PoolPolicyEnterOptions{Policy: "duos"}); err != nil {
			return err
		}
		// Server matches immediately after admitting the member.
		pool.handleFrame(poolEvent("matched", map[string]any{"pool": "duos", "session": "dt-9", "peers": []any{}}))
		return nil
	})
	if err != nil {
		t.Fatalf("awaitPoolMatch: %v", err)
	}
	if event.Session != "dt-9" {
		t.Fatalf("expected session dt-9, got %q", event.Session)
	}
}

// TestAwaitPoolMatch_SubscribesBeforeEnter ensures the listener is registered
// before enter runs, so a match fired mid-enter is not lost.
func TestAwaitPoolMatch_SubscribesBeforeEnter(t *testing.T) {
	pool, _ := newTestPool(enterResponse(nil))

	event, err := awaitPoolMatch(ctx(), pool, func() error {
		if _, err := pool.EnterPolicy(ctx(), &PoolPolicyEnterOptions{}); err != nil {
			return err
		}
		pool.handleFrame(poolEvent("matched", map[string]any{"pool": "lobby", "session": "dt-immediate", "peers": []any{}}))
		return nil
	})
	if err != nil {
		t.Fatalf("awaitPoolMatch: %v", err)
	}
	if event.Session != "dt-immediate" {
		t.Fatalf("expected the immediate match, got %q", event.Session)
	}
}

// TestAwaitPoolMatch_PropagatesEnterError verifies an enter failure short-circuits.
func TestAwaitPoolMatch_PropagatesEnterError(t *testing.T) {
	pool, _ := newTestPool(nil)
	sentinel := errors.New("enter failed")

	_, err := awaitPoolMatch(ctx(), pool, func() error { return sentinel })
	if !errors.Is(err, sentinel) {
		t.Fatalf("expected enter error to propagate, got %v", err)
	}
}

// TestAwaitPoolMatch_HonorsContext verifies a cancelled context ends the wait
// when no match arrives.
func TestAwaitPoolMatch_HonorsContext(t *testing.T) {
	pool, _ := newTestPool(enterResponse(nil))
	timeoutCtx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()

	_, err := awaitPoolMatch(timeoutCtx, pool, func() error {
		_, err := pool.EnterPolicy(ctx(), &PoolPolicyEnterOptions{})
		return err // no match ever arrives
	})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("expected deadline exceeded, got %v", err)
	}
}
