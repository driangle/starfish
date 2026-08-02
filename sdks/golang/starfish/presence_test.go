package starfish

import "testing"

func newTestPresence() *presenceManager {
	return newPresenceManager(
		newConnection(&idGenerator{}, newEventBus()),
		&idGenerator{},
		func() string { return "room-1" },
	)
}

func TestPresenceManager_SeedFromJoin(t *testing.T) {
	p := newTestPresence()

	p.seed([]ClientInfo{
		{ID: "me", Presence: map[string]any{"x": 0.1}},
		{ID: "camera", Presence: map[string]any{"x": 0.4, "y": 0.8}},
		{ID: "lonely"},
	}, "me")

	all := p.getAll()
	// Self is skipped (presence tracks peers); a peer without presence is omitted.
	if len(all) != 1 {
		t.Fatalf("expected 1 seeded peer, got %d: %v", len(all), all)
	}
	if p.get("camera")["x"] != 0.4 {
		t.Errorf("camera presence = %v, want x=0.4", p.get("camera"))
	}
	if p.get("me") != nil {
		t.Errorf("self presence should not be seeded, got %v", p.get("me"))
	}
	if p.get("lonely") != nil {
		t.Errorf("peer without presence should be absent, got %v", p.get("lonely"))
	}
}
