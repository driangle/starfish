package starfish_test

import (
	"testing"

	"github.com/driangle/starfish/servers/golang/starfish"
	"nhooyr.io/websocket"
)

// setSession sets a session-scoped key and drains the set response + changed
// event, leaving the store updated before the caller proceeds.
func setSession(t *testing.T, conn *websocket.Conn, session, key, scope string, value any) {
	t.Helper()
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "set", Resource: "state", Method: "set", Kind: "request", Session: session},
		Payload: map[string]any{"key": key, "scope": scope, "op": "replace", "value": value},
	})
	_ = readFrame(t, conn) // state/set response
	// Only session-scoped sets broadcast a state/changed event.
	if scope == "session" {
		_ = readFrame(t, conn)
	}
}

// joinWithSnapshot joins a session requesting a state snapshot and returns the
// join response.
func joinWithSnapshot(t *testing.T, conn *websocket.Conn, session, mode string) *starfish.Frame {
	t.Helper()
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "join", Resource: "session", Method: "join", Kind: "request", Session: session},
		Payload: map[string]any{"create": true, "snapshot": map[string]any{"state": mode}},
	})
	return readFrame(t, conn)
}

func snapshotEntries(t *testing.T, resp *starfish.Frame) []any {
	t.Helper()
	snap, ok := resp.Payload["snapshot"].(map[string]any)
	if !ok {
		t.Fatalf("missing snapshot in join response: %v", resp.Payload)
	}
	return snap["state"].([]any)
}

func findClient(clients []any, id string) map[string]any {
	for _, c := range clients {
		m := c.(map[string]any)
		if m["id"] == id {
			return m
		}
	}
	return nil
}

func TestJoinResponseIncludesPeerPresence(t *testing.T) {
	env := newTestEnv(t)

	a := env.connect(t)
	aID := getClientID(t, hello(t, a, "a"))
	joinSession(t, a, "s1")
	sendFrame(t, a, &starfish.Frame{
		Header:  starfish.Header{ID: "pr", Resource: "presence", Method: "set", Kind: "request", Session: "s1"},
		Payload: map[string]any{"x": 0.4, "y": 0.8},
	})
	_ = readFrame(t, a) // presence/updated broadcast — a barrier the value is stored

	b := env.connect(t)
	hello(t, b, "b")
	resp := joinSession(t, b, "s1")

	clients := resp.Payload["clients"].([]any)
	peerA := findClient(clients, aID)
	presence, ok := peerA["presence"].(map[string]any)
	if !ok {
		t.Fatalf("peer A missing presence on client list: %v", peerA)
	}
	if presence["x"] != 0.4 {
		t.Fatalf("expected presence x=0.4, got %v", presence)
	}

	// The joining client set no presence, so its own entry omits the field.
	selfB := findClient(clients, getClientID(t, resp))
	if selfB != nil {
		if _, has := selfB["presence"]; has {
			t.Fatalf("joining client should have no presence, got %v", selfB)
		}
	}
}

func TestJoinValuesSnapshot(t *testing.T) {
	env := newTestEnv(t)

	a := env.connect(t)
	hello(t, a, "a")
	joinSession(t, a, "s1")
	setSession(t, a, "s1", "score", "session", map[string]any{"home": 1})

	b := env.connect(t)
	hello(t, b, "b")
	resp := joinWithSnapshot(t, b, "s1", "values")

	entries := snapshotEntries(t, resp)
	entry := entries[0].(map[string]any)
	if entry["key"] != "score" || entry["version"] != float64(1) {
		t.Fatalf("expected score v1, got %v", entry)
	}
	value := entry["value"].(map[string]any)
	if value["home"] != float64(1) {
		t.Fatalf("expected inline value home=1, got %v", entry["value"])
	}
}

func TestJoinManifestSnapshot(t *testing.T) {
	env := newTestEnv(t)

	a := env.connect(t)
	hello(t, a, "a")
	joinSession(t, a, "s1")
	setSession(t, a, "s1", "score", "session", map[string]any{"home": 1})

	b := env.connect(t)
	hello(t, b, "b")
	resp := joinWithSnapshot(t, b, "s1", "manifest")

	entry := snapshotEntries(t, resp)[0].(map[string]any)
	if entry["key"] != "score" || entry["version"] != float64(1) {
		t.Fatalf("expected score v1, got %v", entry)
	}
	if _, has := entry["value"]; has {
		t.Fatalf("manifest entry must omit value, got %v", entry)
	}
}

func TestJoinSnapshotExcludesSelfScope(t *testing.T) {
	env := newTestEnv(t)

	a := env.connect(t)
	hello(t, a, "a")
	joinSession(t, a, "s1")
	setSession(t, a, "s1", "secret", "self", map[string]any{"hidden": true})
	setSession(t, a, "s1", "shared", "session", map[string]any{"open": true})

	b := env.connect(t)
	hello(t, b, "b")
	resp := joinWithSnapshot(t, b, "s1", "values")

	entries := snapshotEntries(t, resp)
	if len(entries) != 1 || entries[0].(map[string]any)["key"] != "shared" {
		t.Fatalf("self-scoped values must be excluded; got %v", entries)
	}
}

func TestJoinOmitsSnapshotByDefault(t *testing.T) {
	env := newTestEnv(t)

	a := env.connect(t)
	hello(t, a, "a")
	resp := joinSession(t, a, "s1")

	if _, has := resp.Payload["snapshot"]; has {
		t.Fatalf("join without a snapshot request must omit snapshot, got %v", resp.Payload)
	}
}
