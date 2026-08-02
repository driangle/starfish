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
