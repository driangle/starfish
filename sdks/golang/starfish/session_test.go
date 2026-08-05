package starfish

import (
	"testing"
)

func TestSessionManager_HandleClientConnected(t *testing.T) {
	conn := newConnection(&idGenerator{}, newEventBus())
	sm := newSessionManager(conn, &idGenerator{})

	sm.mu.Lock()
	sm.session = "test-session"
	sm.clients = []ClientInfo{{ID: "client_1", Name: "first"}}
	sm.mu.Unlock()

	sm.handleFrame(&Frame{
		Header: Header{Resource: "session", Method: "connected"},
		Payload: map[string]any{
			"client": map[string]any{
				"id":   "client_2",
				"name": "second",
				"role": "performer",
			},
		},
	})

	clients := sm.getClients()
	if len(clients) != 2 {
		t.Fatalf("expected 2 clients, got %d", len(clients))
	}
	if clients[1].ID != "client_2" {
		t.Fatalf("expected client_2, got %s", clients[1].ID)
	}
}

func TestSessionManager_HandleClientDisconnected(t *testing.T) {
	conn := newConnection(&idGenerator{}, newEventBus())
	sm := newSessionManager(conn, &idGenerator{})

	sm.mu.Lock()
	sm.session = "test-session"
	sm.clients = []ClientInfo{
		{ID: "client_1", Name: "first"},
		{ID: "client_2", Name: "second"},
	}
	sm.mu.Unlock()

	sm.handleFrame(&Frame{
		Header:  Header{Resource: "session", Method: "disconnected"},
		Payload: map[string]any{"clientId": "client_1"},
	})

	clients := sm.getClients()
	if len(clients) != 1 {
		t.Fatalf("expected 1 client, got %d", len(clients))
	}
	if clients[0].ID != "client_2" {
		t.Fatalf("expected client_2, got %s", clients[0].ID)
	}
}

func TestJoinPayload_IncludesInstance(t *testing.T) {
	payload := joinPayload(&JoinOptions{Create: true, Instance: "2026-07-27-evening"})

	if payload["instance"] != "2026-07-27-evening" {
		t.Errorf("instance = %v, want 2026-07-27-evening", payload["instance"])
	}
	if payload["create"] != true {
		t.Errorf("create = %v, want true", payload["create"])
	}
}

func TestJoinPayload_OmitsInstanceWhenUnset(t *testing.T) {
	payload := joinPayload(&JoinOptions{Create: true})

	if _, ok := payload["instance"]; ok {
		t.Errorf("instance should be omitted when unset, got %v", payload["instance"])
	}
}

func TestJoinPayload_OmitsCreateWhenUnset(t *testing.T) {
	// A bare join omits create (§6.2): the server treats a missing create as
	// false, so join is join-only unless the caller opts into creation.
	payload := joinPayload(&JoinOptions{Name: "alice"})

	if _, ok := payload["create"]; ok {
		t.Errorf("create should be omitted when unset, got %v", payload["create"])
	}
}

func TestJoinPayload_NilOptions(t *testing.T) {
	payload := joinPayload(nil)

	if len(payload) != 0 {
		t.Errorf("expected empty payload for nil options, got %v", payload)
	}
}

func TestSessionManager_IgnoresNonSessionFrames(t *testing.T) {
	conn := newConnection(&idGenerator{}, newEventBus())
	sm := newSessionManager(conn, &idGenerator{})

	sm.mu.Lock()
	sm.clients = []ClientInfo{{ID: "client_1"}}
	sm.mu.Unlock()

	sm.handleFrame(&Frame{
		Header:  Header{Resource: "topic", Method: "message"},
		Payload: map[string]any{},
	})

	clients := sm.getClients()
	if len(clients) != 1 {
		t.Fatalf("expected 1 client unchanged, got %d", len(clients))
	}
}

func TestJoinPayload_IncludesSnapshot(t *testing.T) {
	payload := joinPayload(&JoinOptions{Snapshot: &SnapshotOptions{State: SnapshotValues}})

	snap, ok := payload["snapshot"].(map[string]any)
	if !ok {
		t.Fatalf("snapshot missing or wrong type: %v", payload["snapshot"])
	}
	if snap["state"] != "values" {
		t.Errorf("snapshot.state = %v, want values", snap["state"])
	}
}

func TestJoinPayload_SnapshotDefaultsToNone(t *testing.T) {
	payload := joinPayload(&JoinOptions{Snapshot: &SnapshotOptions{}})

	snap := payload["snapshot"].(map[string]any)
	if snap["state"] != "none" {
		t.Errorf("snapshot.state = %v, want none", snap["state"])
	}
}

func TestJoinPayload_OmitsSnapshotWhenUnset(t *testing.T) {
	payload := joinPayload(&JoinOptions{Name: "alice"})

	if _, ok := payload["snapshot"]; ok {
		t.Errorf("snapshot should be omitted when unset, got %v", payload["snapshot"])
	}
}

func TestParseJoinResult_PresenceOnClientList(t *testing.T) {
	result := parseJoinResult(map[string]any{
		"clientId": "client_a7f3",
		"clients": []any{
			map[string]any{"id": "me", "name": "me", "role": "default"},
			map[string]any{"id": "camera", "role": "sensor", "presence": map[string]any{"x": 0.4, "y": 0.8}},
		},
	})

	if result.ClientID != "client_a7f3" {
		t.Errorf("ClientID = %q, want client_a7f3", result.ClientID)
	}
	if len(result.Clients) != 2 {
		t.Fatalf("expected 2 clients, got %d", len(result.Clients))
	}
	cam := result.Clients[1]
	if cam.ID != "camera" || cam.Presence["x"] != 0.4 || cam.Presence["y"] != 0.8 {
		t.Errorf("camera presence = %v, want {x:0.4 y:0.8}", cam.Presence)
	}
	if result.Snapshot != nil {
		t.Errorf("Snapshot should be nil when absent, got %v", result.Snapshot)
	}
}

func TestParseJoinResult_StateSnapshot(t *testing.T) {
	result := parseJoinResult(map[string]any{
		"clients": []any{},
		"snapshot": map[string]any{
			"state": []any{
				map[string]any{"key": "score", "version": float64(3), "value": map[string]any{"home": float64(1)}},
				map[string]any{"key": "scene", "version": float64(1)},
			},
		},
	})

	if result.Snapshot == nil {
		t.Fatal("Snapshot should be present when the response carries one")
	}
	if len(result.Snapshot.State) != 2 {
		t.Fatalf("expected 2 snapshot entries, got %d", len(result.Snapshot.State))
	}
	score := result.Snapshot.State[0]
	if score.Key != "score" || score.Version != 3 {
		t.Errorf("entry[0] = %+v, want key=score version=3", score)
	}
	if m, ok := score.Value.(map[string]any); !ok || m["home"] != float64(1) {
		t.Errorf("entry[0].Value = %v, want {home:1}", score.Value)
	}
	// A manifest-style entry (no value) leaves Value nil for explicit fetch.
	if result.Snapshot.State[1].Value != nil {
		t.Errorf("entry[1].Value = %v, want nil", result.Snapshot.State[1].Value)
	}
}
