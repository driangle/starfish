package starfish_test

import (
	"testing"

	"github.com/driangle/starfish/servers/golang/starfish"
	"nhooyr.io/websocket"
)

// setSessionState sends a state/set for a session-scoped key.
func setSessionState(t *testing.T, conn *websocket.Conn, session, key string, value any) {
	t.Helper()
	setScopedState(t, conn, session, key, "session", value)
}

// setScopedState sends a state/set for the given scope.
func setScopedState(t *testing.T, conn *websocket.Conn, session, key, scope string, value any) {
	t.Helper()
	sendFrame(t, conn, &starfish.Frame{
		Header: starfish.Header{
			ID:       "set_" + key,
			Resource: "state",
			Method:   "set",
			Kind:     "request",
			Session:  session,
		},
		Payload: map[string]any{
			"key":   key,
			"scope": scope,
			"op":    "replace",
			"value": value,
		},
	})
}

// subscribeState sends a state/subscribe and returns the response frame.
func subscribeState(t *testing.T, conn *websocket.Conn, session string, keys, prefixes []string) *starfish.Frame {
	t.Helper()
	payload := map[string]any{"scope": "session"}
	if keys != nil {
		payload["keys"] = keys
	}
	if prefixes != nil {
		payload["prefixes"] = prefixes
	}
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "sub_1", Resource: "state", Method: "subscribe", Kind: "request", Session: session},
		Payload: payload,
	})
	return readFrameMatching(t, conn, "state", "subscribe")
}

// unsubscribeState sends a state/unsubscribe and returns the response frame.
func unsubscribeState(t *testing.T, conn *websocket.Conn, session string, keys, prefixes []string) *starfish.Frame {
	t.Helper()
	payload := map[string]any{"scope": "session"}
	if keys != nil {
		payload["keys"] = keys
	}
	if prefixes != nil {
		payload["prefixes"] = prefixes
	}
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "unsub_1", Resource: "state", Method: "unsubscribe", Kind: "request", Session: session},
		Payload: payload,
	})
	return readFrameMatching(t, conn, "state", "unsubscribe")
}

// readFrameMatching reads frames until one matches resource/method, skipping
// unrelated frames (e.g. session/connected pushed when a peer joins). Fails on
// timeout via readFrame.
func readFrameMatching(t *testing.T, conn *websocket.Conn, resource, method string) *starfish.Frame {
	t.Helper()
	for {
		f := readFrame(t, conn)
		if f.Header.Resource == resource && f.Header.Method == method {
			return f
		}
	}
}

// changedKey reads the next state/changed event and returns its key.
func changedKey(t *testing.T, conn *websocket.Conn) string {
	t.Helper()
	f := readFrameMatching(t, conn, "state", "changed")
	key, _ := f.Payload["key"].(string)
	return key
}

// twoClients connects the reader (b) first and the setter (a) second, both joined
// to session s. Ordering the reader first means the setter's join produces a
// session/connected event that readFrameMatching harmlessly skips.
func twoClients(t *testing.T, env *testEnv, session string) (a, b *websocket.Conn) {
	t.Helper()
	b = env.connect(t)
	hello(t, b, "reader")
	joinSession(t, b, session)

	a = env.connect(t)
	hello(t, a, "setter")
	joinSession(t, a, session)
	return a, b
}

func TestStateSubscription_FirehoseWhenNoSubscription(t *testing.T) {
	env := newTestEnv(t)
	a, b := twoClients(t, env, "s1")

	// B never subscribes, so it receives every session-scoped change.
	setSessionState(t, a, "s1", "score", 42)

	if got := changedKey(t, b); got != "score" {
		t.Fatalf("expected firehose delivery of \"score\", got %q", got)
	}
}

func TestStateSubscription_ExactKey(t *testing.T) {
	env := newTestEnv(t)
	a, b := twoClients(t, env, "s1")

	if resp := subscribeState(t, b, "s1", []string{"score"}, nil); resp.Payload["status"] != "ok" {
		t.Fatalf("expected subscribe ok, got %#v", resp.Payload)
	}

	// "lives" is filtered out; "score" matches. B's next change is "score".
	setSessionState(t, a, "s1", "lives", 3)
	setSessionState(t, a, "s1", "score", 42)

	if got := changedKey(t, b); got != "score" {
		t.Fatalf("expected only \"score\" delivered, got %q", got)
	}
}

func TestStateSubscription_Prefix(t *testing.T) {
	env := newTestEnv(t)
	a, b := twoClients(t, env, "s1")

	subscribeState(t, b, "s1", nil, []string{"sketch/"})

	// "score" is filtered; "sketch/a" matches the prefix.
	setSessionState(t, a, "s1", "score", 1)
	setSessionState(t, a, "s1", "sketch/a", 2)

	if got := changedKey(t, b); got != "sketch/a" {
		t.Fatalf("expected prefix match \"sketch/a\" delivered, got %q", got)
	}
}

func TestStateSubscription_UnsubscribeAllRestoresFirehose(t *testing.T) {
	env := newTestEnv(t)
	a, b := twoClients(t, env, "s1")

	subscribeState(t, b, "s1", []string{"score"}, nil)
	// Empty payload clears all subscriptions -> firehose resumes.
	if resp := unsubscribeState(t, b, "s1", nil, nil); resp.Payload["status"] != "ok" {
		t.Fatalf("expected unsubscribe ok, got %#v", resp.Payload)
	}

	// "other" would have been filtered while subscribed to "score" only.
	setSessionState(t, a, "s1", "other", 7)

	if got := changedKey(t, b); got != "other" {
		t.Fatalf("expected firehose to resume and deliver \"other\", got %q", got)
	}
}

func TestStateSubscription_UnsubscribeSpecificKey(t *testing.T) {
	env := newTestEnv(t)
	a, b := twoClients(t, env, "s1")

	subscribeState(t, b, "s1", []string{"score", "lives"}, nil)
	unsubscribeState(t, b, "s1", []string{"score"}, nil)

	// "score" was removed (still subscribed to "lives"), so it is filtered out and
	// "lives" is the next change B sees.
	setSessionState(t, a, "s1", "score", 1)
	setSessionState(t, a, "s1", "lives", 2)

	if got := changedKey(t, b); got != "lives" {
		t.Fatalf("expected only \"lives\" delivered after unsubscribing \"score\", got %q", got)
	}
}

func TestStateSubscription_SelfScopeNeverFannedOut(t *testing.T) {
	env := newTestEnv(t)
	a, b := twoClients(t, env, "s1")

	// A self-scoped set is private and must not reach B at all. A following
	// session-scoped set proves B only ever sees the session change.
	setScopedState(t, a, "s1", "secret", "self", "hidden")
	setSessionState(t, a, "s1", "marker", 1)

	if got := changedKey(t, b); got != "marker" {
		t.Fatalf("expected self-scoped change withheld and \"marker\" delivered, got %q", got)
	}
}

func TestStateSubscription_InvalidSubscription(t *testing.T) {
	env := newTestEnv(t)
	conn := env.connect(t)
	hello(t, conn, "c")
	joinSession(t, conn, "s1")

	// Neither keys nor prefixes -> state.invalid_subscription.
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "sub_bad", Resource: "state", Method: "subscribe", Kind: "request", Session: "s1"},
		Payload: map[string]any{"scope": "session"},
	})
	resp := readFrameMatching(t, conn, "state", "subscribe")

	if resp.Payload["status"] != "error" {
		t.Fatalf("expected error status, got %#v", resp.Payload)
	}
	if code := errorCode(t, resp); code != "state.invalid_subscription" {
		t.Fatalf("expected state.invalid_subscription, got %q", code)
	}
}
