package starfish_test

import (
	"testing"

	"github.com/driangle/starfish/servers/golang/starfish"
)

func TestProjectStoreCreateAndGet(t *testing.T) {
	store := starfish.NewInMemoryProjectStore()

	res := store.Create(starfish.ProjectInput{
		ID:          "studio-42",
		DisplayName: "Studio 42",
		Policies: []starfish.MatchmakingPolicy{
			{Name: "duos", Mode: starfish.PoolModeAuto, GroupSize: 2, Default: true},
		},
	})
	if !res.OK {
		t.Fatalf("expected create to succeed, got reason %q", res.Reason)
	}
	if res.Project.ID != "studio-42" {
		t.Fatalf("expected id studio-42, got %q", res.Project.ID)
	}
	// Omitted keys/policies normalize to empty (non-nil) slices for stable JSON.
	if res.Project.Keys == nil {
		t.Fatal("keys should normalize to empty slice, not nil")
	}

	got := store.Get("studio-42")
	if got == nil || got.DisplayName != "Studio 42" {
		t.Fatalf("expected to read back Studio 42, got %#v", got)
	}
	if store.Get("missing") != nil {
		t.Fatal("unknown id should return nil")
	}
}

func TestProjectStoreReservedAndConflict(t *testing.T) {
	store := starfish.NewInMemoryProjectStore()

	if res := store.Create(starfish.ProjectInput{ID: "default"}); res.OK || res.Reason != starfish.CreateReserved {
		t.Fatalf("expected reserved rejection for default, got %#v", res)
	}

	store.Create(starfish.ProjectInput{ID: "dup"})
	if res := store.Create(starfish.ProjectInput{ID: "dup"}); res.OK || res.Reason != starfish.CreateConflict {
		t.Fatalf("expected conflict on duplicate id, got %#v", res)
	}
}

func TestProjectStoreUpdatePatchesPresentFields(t *testing.T) {
	store := starfish.NewInMemoryProjectStore()
	store.Create(starfish.ProjectInput{ID: "p", DisplayName: "Old", Lockdown: false})

	lock := true
	updated := store.Update("p", starfish.ProjectPatch{Lockdown: &lock})
	if updated == nil || !updated.Lockdown {
		t.Fatalf("expected lockdown patched to true, got %#v", updated)
	}
	// An omitted field is left unchanged.
	if updated.DisplayName != "Old" {
		t.Fatalf("displayName should be unchanged, got %q", updated.DisplayName)
	}

	if store.Update("missing", starfish.ProjectPatch{Lockdown: &lock}) != nil {
		t.Fatal("update of unknown id should return nil")
	}
}

func TestProjectStoreDeleteAndList(t *testing.T) {
	store := starfish.NewInMemoryProjectStore()
	store.Create(starfish.ProjectInput{ID: "a"})
	store.Create(starfish.ProjectInput{ID: "b"})

	if n := len(store.List()); n != 2 {
		t.Fatalf("expected 2 projects listed, got %d", n)
	}
	if !store.Delete("a") {
		t.Fatal("delete of existing id should report true")
	}
	if store.Delete("a") {
		t.Fatal("delete of already-removed id should report false")
	}
	if n := len(store.List()); n != 1 {
		t.Fatalf("expected 1 project after delete, got %d", n)
	}
}

func TestProjectStoreFindByKey(t *testing.T) {
	store := starfish.NewInMemoryProjectStore()
	store.Create(starfish.ProjectInput{
		ID:   "bound",
		Keys: []starfish.ProjectKey{{"type": "shared-secret", "secret": "s3cr3t"}},
	})

	match := store.FindByKey(map[string]any{"type": "shared-secret", "secret": "s3cr3t"})
	if match == nil || match.ID != "bound" {
		t.Fatalf("expected credential to bind to project bound, got %#v", match)
	}
	if store.FindByKey(map[string]any{"type": "shared-secret", "secret": "wrong"}) != nil {
		t.Fatal("non-matching credential should not bind")
	}
	if store.FindByKey(nil) != nil {
		t.Fatal("nil auth should not bind")
	}
}

func TestProjectStorePolicyHelpers(t *testing.T) {
	p := &starfish.ProjectConfig{Policies: []starfish.MatchmakingPolicy{
		{Name: "duos", Mode: starfish.PoolModeAuto, GroupSize: 2, Default: true},
		{Name: "squads", Mode: starfish.PoolModeAuto, GroupSize: 4},
	}}

	if def := starfish.DefaultPolicy(p); def == nil || def.Name != "duos" {
		t.Fatalf("expected default policy duos, got %#v", def)
	}
	if got := starfish.FindPolicy(p, "squads"); got == nil || got.GroupSize != 4 {
		t.Fatalf("expected to find squads, got %#v", got)
	}
	if starfish.FindPolicy(p, "nope") != nil {
		t.Fatal("unknown policy should return nil")
	}
	if starfish.DefaultPolicy(&starfish.ProjectConfig{}) != nil {
		t.Fatal("project with no policies has no default")
	}
}
