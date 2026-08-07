package integration

import (
	"context"
	"testing"
	"time"

	"github.com/driangle/starfish/sdks/golang/starfish"
)

func TestStateSetGet(t *testing.T) {
	url := serverURL(t)

	client := newClient(url, "state-test")

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err := client.Connect(ctx); err != nil {
		t.Fatalf("connect failed: %v", err)
	}
	defer client.Disconnect(context.Background())

	if _, err := client.Join(ctx, uniqueSession("state"), &starfish.JoinOptions{Create: true}); err != nil {
		t.Fatalf("join failed: %v", err)
	}

	setResult, err := client.Set(ctx, &starfish.SetOptions{
		Key:   "score",
		Scope: starfish.ScopeSession,
		Op:    starfish.OpReplace,
		Value: 42,
	})
	if err != nil {
		t.Fatalf("set failed: %v", err)
	}
	if setResult.Version < 1 {
		t.Fatalf("expected version >= 1, got %d", setResult.Version)
	}

	getResult, err := client.Get(ctx, &starfish.GetOptions{
		Key:   "score",
		Scope: starfish.ScopeSession,
	})
	if err != nil {
		t.Fatalf("get failed: %v", err)
	}
	if getResult.Value != float64(42) {
		t.Fatalf("unexpected value: %v", getResult.Value)
	}
}
