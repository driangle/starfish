package starfish_test

import (
	"testing"

	"github.com/driangle/starfish/servers/golang/starfish"
	"nhooyr.io/websocket"
)

// saveSessionData sends a data/save for a session-scoped key.
func saveSessionData(t *testing.T, conn *websocket.Conn, session, key string, data any) {
	t.Helper()
	saveScopedData(t, conn, session, key, "session", data)
}

// saveScopedData sends a data/save for the given scope.
func saveScopedData(t *testing.T, conn *websocket.Conn, session, key, scope string, data any) {
	t.Helper()
	sendFrame(t, conn, &starfish.Frame{
		Header: starfish.Header{
			ID:       "save_" + key,
			Resource: "data",
			Method:   "save",
			Kind:     "request",
			Session:  session,
		},
		Payload: map[string]any{
			"key":   key,
			"scope": scope,
			"op":    "replace",
			"data":  data,
		},
	})
}

// subscribeData sends a data/subscribe and returns the response frame.
func subscribeData(t *testing.T, conn *websocket.Conn, session string, keys, prefixes []string) *starfish.Frame {
	t.Helper()
	payload := map[string]any{"scope": "session"}
	if keys != nil {
		payload["keys"] = keys
	}
	if prefixes != nil {
		payload["prefixes"] = prefixes
	}
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "sub_1", Resource: "data", Method: "subscribe", Kind: "request", Session: session},
		Payload: payload,
	})
	return readFrameMatching(t, conn, "data", "subscribe")
}

// unsubscribeData sends a data/unsubscribe and returns the response frame.
func unsubscribeData(t *testing.T, conn *websocket.Conn, session string, keys, prefixes []string) *starfish.Frame {
	t.Helper()
	payload := map[string]any{"scope": "session"}
	if keys != nil {
		payload["keys"] = keys
	}
	if prefixes != nil {
		payload["prefixes"] = prefixes
	}
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "unsub_1", Resource: "data", Method: "unsubscribe", Kind: "request", Session: session},
		Payload: payload,
	})
	return readFrameMatching(t, conn, "data", "unsubscribe")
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

// changedKey reads the next data/changed event and returns its key.
func changedKey(t *testing.T, conn *websocket.Conn) string {
	t.Helper()
	f := readFrameMatching(t, conn, "data", "changed")
	key, _ := f.Payload["key"].(string)
	return key
}

// twoClients connects the reader (b) first and the saver (a) second, both joined
// to session s. Ordering the reader first means the saver's join produces a
// session/connected event that readFrameMatching harmlessly skips.
func twoClients(t *testing.T, env *testEnv, session string) (a, b *websocket.Conn) {
	t.Helper()
	b = env.connect(t)
	hello(t, b, "reader")
	joinSession(t, b, session)

	a = env.connect(t)
	hello(t, a, "saver")
	joinSession(t, a, session)
	return a, b
}

func TestDataSubscription_FirehoseWhenNoSubscription(t *testing.T) {
	env := newTestEnv(t)
	a, b := twoClients(t, env, "s1")

	// B never subscribes, so it receives every session-scoped change.
	saveSessionData(t, a, "s1", "score", 42)

	if got := changedKey(t, b); got != "score" {
		t.Fatalf("expected firehose delivery of \"score\", got %q", got)
	}
}

func TestDataSubscription_ExactKey(t *testing.T) {
	env := newTestEnv(t)
	a, b := twoClients(t, env, "s1")

	if resp := subscribeData(t, b, "s1", []string{"score"}, nil); resp.Payload["status"] != "ok" {
		t.Fatalf("expected subscribe ok, got %#v", resp.Payload)
	}

	// "lives" is filtered out; "score" matches. B's next change is "score".
	saveSessionData(t, a, "s1", "lives", 3)
	saveSessionData(t, a, "s1", "score", 42)

	if got := changedKey(t, b); got != "score" {
		t.Fatalf("expected only \"score\" delivered, got %q", got)
	}
}

func TestDataSubscription_Prefix(t *testing.T) {
	env := newTestEnv(t)
	a, b := twoClients(t, env, "s1")

	subscribeData(t, b, "s1", nil, []string{"sketch/"})

	// "score" is filtered; "sketch/a" matches the prefix.
	saveSessionData(t, a, "s1", "score", 1)
	saveSessionData(t, a, "s1", "sketch/a", 2)

	if got := changedKey(t, b); got != "sketch/a" {
		t.Fatalf("expected prefix match \"sketch/a\" delivered, got %q", got)
	}
}

func TestDataSubscription_UnsubscribeAllRestoresFirehose(t *testing.T) {
	env := newTestEnv(t)
	a, b := twoClients(t, env, "s1")

	subscribeData(t, b, "s1", []string{"score"}, nil)
	// Empty payload clears all subscriptions -> firehose resumes.
	if resp := unsubscribeData(t, b, "s1", nil, nil); resp.Payload["status"] != "ok" {
		t.Fatalf("expected unsubscribe ok, got %#v", resp.Payload)
	}

	// "other" would have been filtered while subscribed to "score" only.
	saveSessionData(t, a, "s1", "other", 7)

	if got := changedKey(t, b); got != "other" {
		t.Fatalf("expected firehose to resume and deliver \"other\", got %q", got)
	}
}

func TestDataSubscription_UnsubscribeSpecificKey(t *testing.T) {
	env := newTestEnv(t)
	a, b := twoClients(t, env, "s1")

	subscribeData(t, b, "s1", []string{"score", "lives"}, nil)
	unsubscribeData(t, b, "s1", []string{"score"}, nil)

	// "score" was removed (still subscribed to "lives"), so it is filtered out and
	// "lives" is the next change B sees.
	saveSessionData(t, a, "s1", "score", 1)
	saveSessionData(t, a, "s1", "lives", 2)

	if got := changedKey(t, b); got != "lives" {
		t.Fatalf("expected only \"lives\" delivered after unsubscribing \"score\", got %q", got)
	}
}

func TestDataSubscription_SelfScopeNeverFannedOut(t *testing.T) {
	env := newTestEnv(t)
	a, b := twoClients(t, env, "s1")

	// A self-scoped save is private and must not reach B at all. A following
	// session-scoped save proves B only ever sees the session change.
	saveScopedData(t, a, "s1", "secret", "self", "hidden")
	saveSessionData(t, a, "s1", "marker", 1)

	if got := changedKey(t, b); got != "marker" {
		t.Fatalf("expected self-scoped change withheld and \"marker\" delivered, got %q", got)
	}
}

func TestDataSubscription_InvalidSubscription(t *testing.T) {
	env := newTestEnv(t)
	conn := env.connect(t)
	hello(t, conn, "c")
	joinSession(t, conn, "s1")

	// Neither keys nor prefixes -> data.invalid_subscription.
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "sub_bad", Resource: "data", Method: "subscribe", Kind: "request", Session: "s1"},
		Payload: map[string]any{"scope": "session"},
	})
	resp := readFrameMatching(t, conn, "data", "subscribe")

	if resp.Payload["status"] != "error" {
		t.Fatalf("expected error status, got %#v", resp.Payload)
	}
	if code := errorCode(t, resp); code != "data.invalid_subscription" {
		t.Fatalf("expected data.invalid_subscription, got %q", code)
	}
}
