package starfish

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"
)

// fakeStateConn is a stateTransport double: it records sent frames and returns a
// queued response (or error) for sendAndWait.
type fakeStateConn struct {
	mu       sync.Mutex
	frames   []*Frame
	response *Frame
	waitErr  error
	sendErr  error
}

func (f *fakeStateConn) send(_ context.Context, frame *Frame) error {
	f.mu.Lock()
	f.frames = append(f.frames, frame)
	f.mu.Unlock()
	return f.sendErr
}

func (f *fakeStateConn) sendAndWait(_ context.Context, frame *Frame, _ time.Duration) (*Frame, error) {
	f.mu.Lock()
	f.frames = append(f.frames, frame)
	f.mu.Unlock()
	if f.waitErr != nil {
		return nil, f.waitErr
	}
	return f.response, nil
}

func (f *fakeStateConn) sent() []*Frame {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := make([]*Frame, len(f.frames))
	copy(out, f.frames)
	return out
}

func newTestStateManager() (*stateManager, *fakeStateConn) {
	conn := &fakeStateConn{}
	return newStateManager(conn, &idGenerator{}, func() string { return "show-abc" }), conn
}

func changedFrame(key, scope string) *Frame {
	return &Frame{
		Header:  Header{Resource: "state", Method: "changed", Kind: "event", Session: "show-abc"},
		Payload: map[string]any{"key": key, "scope": scope, "op": "replace"},
	}
}

func TestState_SubscribeSendsFrameAndUnionsAdditively(t *testing.T) {
	d, conn := newTestStateManager()

	if err := d.subscribe(context.Background(), &StateSubscribeOptions{Keys: []string{"score"}, Prefixes: []string{"sketch/"}}); err != nil {
		t.Fatalf("subscribe: %v", err)
	}

	frames := conn.sent()
	if len(frames) != 1 {
		t.Fatalf("expected 1 frame, got %d", len(frames))
	}
	f := frames[0]
	if f.Header.Resource != "state" || f.Header.Method != "subscribe" || f.Header.Kind != "request" {
		t.Fatalf("unexpected header: %+v", f.Header)
	}
	if f.Header.Session != "show-abc" {
		t.Fatalf("unexpected session: %s", f.Header.Session)
	}
	if got := f.Payload["scope"]; got != string(ScopeSession) {
		t.Fatalf("unexpected scope: %v", got)
	}
	if keys, _ := f.Payload["keys"].([]string); len(keys) != 1 || keys[0] != "score" {
		t.Fatalf("unexpected keys: %v", f.Payload["keys"])
	}
	if pre, _ := f.Payload["prefixes"].([]string); len(pre) != 1 || pre[0] != "sketch/" {
		t.Fatalf("unexpected prefixes: %v", f.Payload["prefixes"])
	}

	// A second subscribe unions into the existing set.
	if err := d.subscribe(context.Background(), &StateSubscribeOptions{Keys: []string{"lives"}}); err != nil {
		t.Fatalf("subscribe 2: %v", err)
	}
	d.mu.RLock()
	_, hasScore := d.keys["score"]
	_, hasLives := d.keys["lives"]
	_, hasPrefix := d.prefixes["sketch/"]
	d.mu.RUnlock()
	if !hasScore || !hasLives || !hasPrefix {
		t.Fatalf("expected union of subscriptions, got keys=%v prefixes=%v", d.keys, d.prefixes)
	}
}

func TestState_SubscribeWithoutKeysOrPrefixesFails(t *testing.T) {
	d, conn := newTestStateManager()

	err := d.subscribe(context.Background(), &StateSubscribeOptions{})
	if !errors.Is(err, ErrInvalidSubscription) {
		t.Fatalf("expected ErrInvalidSubscription, got %v", err)
	}
	if len(conn.sent()) != 0 {
		t.Fatalf("expected no frame sent, got %d", len(conn.sent()))
	}

	if err := d.subscribe(context.Background(), nil); !errors.Is(err, ErrInvalidSubscription) {
		t.Fatalf("expected ErrInvalidSubscription for nil opts, got %v", err)
	}
}

func TestState_UnsubscribeSpecificPrunesSet(t *testing.T) {
	d, conn := newTestStateManager()
	_ = d.subscribe(context.Background(), &StateSubscribeOptions{Keys: []string{"score", "lives"}, Prefixes: []string{"sketch/"}})

	if err := d.unsubscribe(context.Background(), &StateSubscribeOptions{Keys: []string{"score"}}); err != nil {
		t.Fatalf("unsubscribe: %v", err)
	}

	last := conn.sent()[len(conn.sent())-1]
	if last.Header.Method != "unsubscribe" || last.Header.Kind != "request" {
		t.Fatalf("unexpected header: %+v", last.Header)
	}
	if keys, _ := last.Payload["keys"].([]string); len(keys) != 1 || keys[0] != "score" {
		t.Fatalf("unexpected keys: %v", last.Payload["keys"])
	}

	d.mu.RLock()
	_, hasScore := d.keys["score"]
	_, hasLives := d.keys["lives"]
	_, hasPrefix := d.prefixes["sketch/"]
	d.mu.RUnlock()
	if hasScore {
		t.Fatal("expected score to be removed")
	}
	if !hasLives || !hasPrefix {
		t.Fatalf("expected lives and sketch/ to remain, got keys=%v prefixes=%v", d.keys, d.prefixes)
	}
}

func TestState_UnsubscribeEmptyClearsAll(t *testing.T) {
	d, conn := newTestStateManager()
	_ = d.subscribe(context.Background(), &StateSubscribeOptions{Keys: []string{"score"}, Prefixes: []string{"sketch/"}})

	if err := d.unsubscribe(context.Background(), nil); err != nil {
		t.Fatalf("unsubscribe: %v", err)
	}

	last := conn.sent()[len(conn.sent())-1]
	if _, ok := last.Payload["keys"]; ok {
		t.Fatalf("expected no keys in clear-all payload, got %v", last.Payload["keys"])
	}
	if _, ok := last.Payload["prefixes"]; ok {
		t.Fatalf("expected no prefixes in clear-all payload, got %v", last.Payload["prefixes"])
	}
	if last.Payload["scope"] != string(ScopeSession) {
		t.Fatalf("expected scope in clear-all payload, got %v", last.Payload["scope"])
	}

	d.mu.RLock()
	n := len(d.keys) + len(d.prefixes)
	d.mu.RUnlock()
	if n != 0 {
		t.Fatalf("expected empty subscription set, got %d entries", n)
	}
}

func TestState_RoutingExactKey(t *testing.T) {
	d, _ := newTestStateManager()
	_ = d.subscribe(context.Background(), &StateSubscribeOptions{Keys: []string{"score"}})

	var got []string
	d.onChanged(func(f *Frame) { got = append(got, f.Payload["key"].(string)) })

	d.handleChanged(changedFrame("score", "session"))
	d.handleChanged(changedFrame("lives", "session"))

	if len(got) != 1 || got[0] != "score" {
		t.Fatalf("expected only score delivered, got %v", got)
	}
}

func TestState_RoutingPrefix(t *testing.T) {
	d, _ := newTestStateManager()
	_ = d.subscribe(context.Background(), &StateSubscribeOptions{Prefixes: []string{"sketch/"}})

	var got []string
	d.onChanged(func(f *Frame) { got = append(got, f.Payload["key"].(string)) })

	d.handleChanged(changedFrame("sketch/foo", "session"))
	d.handleChanged(changedFrame("sketch/bar", "session"))
	d.handleChanged(changedFrame("sketchpad", "session")) // literal prefix "sketch/" does not match
	d.handleChanged(changedFrame("score", "session"))

	if len(got) != 2 || got[0] != "sketch/foo" || got[1] != "sketch/bar" {
		t.Fatalf("expected sketch/-prefixed keys delivered, got %v", got)
	}
}

func TestState_RoutingFirehoseWithNoSubscription(t *testing.T) {
	d, _ := newTestStateManager()

	var count int
	d.onChanged(func(f *Frame) { count++ })

	d.handleChanged(changedFrame("score", "session"))
	d.handleChanged(changedFrame("lives", "session"))

	if count != 2 {
		t.Fatalf("expected firehose delivery of all changes, got %d", count)
	}
}

func TestState_RoutingSelfScopeAlwaysDelivered(t *testing.T) {
	d, _ := newTestStateManager()
	_ = d.subscribe(context.Background(), &StateSubscribeOptions{Keys: []string{"score"}})

	var got []string
	d.onChanged(func(f *Frame) { got = append(got, f.Payload["key"].(string)) })

	// A self-scoped change to an unsubscribed key is still delivered (private).
	d.handleChanged(changedFrame("cursor", "self"))

	if len(got) != 1 || got[0] != "cursor" {
		t.Fatalf("expected self-scoped change delivered, got %v", got)
	}
}

func TestState_UnsubscribeStopsDelivery(t *testing.T) {
	d, _ := newTestStateManager()
	_ = d.subscribe(context.Background(), &StateSubscribeOptions{Keys: []string{"score"}})

	var count int
	d.onChanged(func(f *Frame) { count++ })

	d.handleChanged(changedFrame("score", "session"))
	_ = d.unsubscribe(context.Background(), &StateSubscribeOptions{Keys: []string{"score"}})
	d.handleChanged(changedFrame("score", "session"))

	// After unsubscribing the only key, the set is empty -> firehose resumes and
	// score is delivered again. Assert the first delivery happened and the second
	// (now firehose) also arrives, i.e. no delivery was lost.
	if count != 2 {
		t.Fatalf("expected 2 deliveries (subscribed, then firehose), got %d", count)
	}
}

func TestState_UnsubscribeStopsDeliveryForRemovedKey(t *testing.T) {
	d, _ := newTestStateManager()
	_ = d.subscribe(context.Background(), &StateSubscribeOptions{Keys: []string{"score", "lives"}})

	var got []string
	d.onChanged(func(f *Frame) { got = append(got, f.Payload["key"].(string)) })

	_ = d.unsubscribe(context.Background(), &StateSubscribeOptions{Keys: []string{"score"}})
	d.handleChanged(changedFrame("score", "session")) // removed -> filtered out
	d.handleChanged(changedFrame("lives", "session")) // still subscribed -> delivered

	if len(got) != 1 || got[0] != "lives" {
		t.Fatalf("expected only lives delivered after unsubscribing score, got %v", got)
	}
}

func TestState_Resubscribe(t *testing.T) {
	d, conn := newTestStateManager()
	_ = d.subscribe(context.Background(), &StateSubscribeOptions{Keys: []string{"score"}, Prefixes: []string{"sketch/"}})

	before := len(conn.sent())
	d.resubscribe(context.Background())

	frames := conn.sent()
	if len(frames) != before+1 {
		t.Fatalf("expected exactly one resubscribe frame, sent %d then %d", before, len(frames))
	}
	f := frames[len(frames)-1]
	if f.Header.Method != "subscribe" {
		t.Fatalf("expected subscribe frame, got %s", f.Header.Method)
	}
	keys, _ := f.Payload["keys"].([]string)
	pre, _ := f.Payload["prefixes"].([]string)
	if len(keys) != 1 || keys[0] != "score" || len(pre) != 1 || pre[0] != "sketch/" {
		t.Fatalf("expected full set re-sent, got keys=%v prefixes=%v", keys, pre)
	}
}

func TestState_ResubscribeNoopWhenEmpty(t *testing.T) {
	d, conn := newTestStateManager()
	d.resubscribe(context.Background())
	if len(conn.sent()) != 0 {
		t.Fatalf("expected no frame when subscription set is empty, got %d", len(conn.sent()))
	}
}

func TestParseStateResult(t *testing.T) {
	payload := map[string]any{
		"key":       "score",
		"scope":     "session",
		"value":     float64(42),
		"version":   float64(3),
		"op":        "replace",
		"updatedBy": "client_a",
	}

	r := parseStateResult(payload)

	if r.Key != "score" {
		t.Fatalf("unexpected key: %s", r.Key)
	}
	if r.Scope != ScopeSession {
		t.Fatalf("unexpected scope: %s", r.Scope)
	}
	if r.Value != float64(42) {
		t.Fatalf("unexpected value: %v", r.Value)
	}
	if r.Version != 3 {
		t.Fatalf("unexpected version: %d", r.Version)
	}
	if r.Op != OpReplace {
		t.Fatalf("unexpected op: %s", r.Op)
	}
	if r.From != "client_a" {
		t.Fatalf("unexpected from: %s", r.From)
	}
}

func TestParseStateResult_Nil(t *testing.T) {
	r := parseStateResult(nil)
	if r == nil {
		t.Fatal("expected non-nil result")
	}
	if r.Key != "" || r.Version != 0 {
		t.Fatalf("expected empty result, got %+v", r)
	}
}
