package starfish_test

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/driangle/starfish/servers/golang/starfish"
	"nhooyr.io/websocket"
)

// newProjectEnv builds a test env whose Project store is provisioned ahead of
// time, so referenced Projects operate in declared mode.
func newProjectEnv(t *testing.T, provision func(store starfish.ProjectStore)) *testEnv {
	t.Helper()
	config := starfish.DefaultConfig()
	config.HeartbeatInterval = 5 * time.Second
	config.HeartbeatTimeout = 10 * time.Second
	config.ResumeTimeout = 500 * time.Millisecond
	store := starfish.NewInMemoryProjectStore()
	if provision != nil {
		provision(store)
	}
	config.ProjectStore = store
	hub := starfish.NewServer(config)
	server := httptest.NewServer(hub)
	t.Cleanup(func() { server.Close() })
	return &testEnv{hub: hub, server: server}
}

// helloAuth performs a handshake declaring a Project and an auth envelope.
func helloAuth(t *testing.T, conn *websocket.Conn, name, project string, auth map[string]any) *starfish.Frame {
	t.Helper()
	payload := map[string]any{
		"versions": []int{1},
		"client":   map[string]any{"name": name, "role": "test"},
	}
	if project != "" {
		payload["project"] = project
	}
	if auth != nil {
		payload["auth"] = auth
	}
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "hello_1", Resource: "client", Method: "hello", Kind: "request", V: 1},
		Payload: payload,
	})
	return readFrame(t, conn)
}

// enterPolicy enters a pool by policy name (empty name uses the Project default).
func enterPolicy(t *testing.T, conn *websocket.Conn, policy string) *starfish.Frame {
	t.Helper()
	payload := map[string]any{}
	if policy != "" {
		payload["policy"] = policy
	}
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "enter_1", Resource: "pool", Method: "enter", Kind: "request"},
		Payload: payload,
	})
	return readFrame(t, conn)
}

func duosProject(id string, lockdown bool) starfish.ProjectInput {
	return starfish.ProjectInput{
		ID:       id,
		Lockdown: lockdown,
		Policies: []starfish.MatchmakingPolicy{
			{Name: "duos", Mode: starfish.PoolModeAuto, GroupSize: 2, Default: true},
		},
	}
}

// --- policy-based matchmaking ---

func TestPolicyBasedEntryAutoMatches(t *testing.T) {
	env := newProjectEnv(t, func(s starfish.ProjectStore) {
		s.Create(duosProject("studio", false))
	})

	a := env.connect(t)
	helloNS(t, a, "a", "studio")
	b := env.connect(t)
	helloNS(t, b, "b", "studio")

	enterPolicy(t, a, "duos") // enter response
	enterPolicy(t, b, "duos") // enter response

	if m := readFrame(t, a); m.Header.Resource != "pool" || m.Header.Method != "matched" {
		t.Fatalf("A expected pool/matched, got %s/%s", m.Header.Resource, m.Header.Method)
	}
	if m := readFrame(t, b); m.Header.Resource != "pool" || m.Header.Method != "matched" {
		t.Fatalf("B expected pool/matched, got %s/%s", m.Header.Resource, m.Header.Method)
	}

	// The policy name is the pool name; clients supplied no pool config.
	if env.hub.GetPool("duos", "studio") == nil && env.hub.GetPool("lobby", "studio") != nil {
		t.Fatal("policy entry must use the policy name as the pool name")
	}
}

func TestPolicyDefaultResolution(t *testing.T) {
	env := newProjectEnv(t, func(s starfish.ProjectStore) {
		s.Create(duosProject("studio", false))
	})

	a := env.connect(t)
	helloNS(t, a, "a", "studio")
	b := env.connect(t)
	helloNS(t, b, "b", "studio")

	enterPolicy(t, a, "") // omit policy → default
	enterPolicy(t, b, "")

	if m := readFrame(t, a); m.Header.Method != "matched" {
		t.Fatalf("A expected matched via default policy, got %s", m.Header.Method)
	}
	if m := readFrame(t, b); m.Header.Method != "matched" {
		t.Fatalf("B expected matched via default policy, got %s", m.Header.Method)
	}
}

func TestPolicyNotFound(t *testing.T) {
	env := newProjectEnv(t, func(s starfish.ProjectStore) {
		s.Create(duosProject("studio", false))
	})

	conn := env.connect(t)
	helloNS(t, conn, "c", "studio")
	if code := errorCode(t, enterPolicy(t, conn, "nope")); code != "pool.policy_not_found" {
		t.Fatalf("expected pool.policy_not_found, got %q", code)
	}
}

func TestPolicyRequiredWhenNoDefault(t *testing.T) {
	env := newProjectEnv(t, func(s starfish.ProjectStore) {
		s.Create(starfish.ProjectInput{
			ID: "studio",
			Policies: []starfish.MatchmakingPolicy{
				{Name: "duos", Mode: starfish.PoolModeAuto, GroupSize: 2}, // no default
			},
		})
	})

	conn := env.connect(t)
	helloNS(t, conn, "c", "studio")
	if code := errorCode(t, enterPolicy(t, conn, "")); code != "pool.policy_required" {
		t.Fatalf("expected pool.policy_required, got %q", code)
	}
}

func TestImplicitProjectHasNoPolicies(t *testing.T) {
	env := newTestEnv(t) // no provisioned projects

	conn := env.connect(t)
	helloNS(t, conn, "c", "adhoc-only")
	// A named policy in an implicit Project is "not found".
	if code := errorCode(t, enterPolicy(t, conn, "duos")); code != "pool.policy_not_found" {
		t.Fatalf("expected pool.policy_not_found in implicit project, got %q", code)
	}
}

// --- lockdown enforcement ---

func TestLockdownRejectsAdHocSession(t *testing.T) {
	env := newProjectEnv(t, func(s starfish.ProjectStore) {
		s.Create(duosProject("locked", true))
	})

	conn := env.connect(t)
	helloNS(t, conn, "c", "locked")
	if code := errorCode(t, joinSession(t, conn, "lobby")); code != "project.lockdown" {
		t.Fatalf("expected project.lockdown on ad-hoc session, got %q", code)
	}
}

func TestLockdownRejectsAdHocPool(t *testing.T) {
	env := newProjectEnv(t, func(s starfish.ProjectStore) {
		s.Create(duosProject("locked", true))
	})

	conn := env.connect(t)
	helloNS(t, conn, "c", "locked")
	if code := errorCode(t, enterAutoPool(t, conn)); code != "project.lockdown" {
		t.Fatalf("expected project.lockdown on ad-hoc pool, got %q", code)
	}
}

func TestLockdownAllowsPolicyEntry(t *testing.T) {
	env := newProjectEnv(t, func(s starfish.ProjectStore) {
		s.Create(duosProject("locked", true))
	})

	conn := env.connect(t)
	helloNS(t, conn, "c", "locked")
	resp := enterPolicy(t, conn, "duos")
	if got := resp.Payload["status"]; got != "ok" {
		t.Fatalf("policy entry should be allowed under lockdown, got %#v", resp.Payload)
	}
}

func TestNonLockdownDeclaredAllowsAdHoc(t *testing.T) {
	env := newProjectEnv(t, func(s starfish.ProjectStore) {
		s.Create(duosProject("open", false))
	})

	conn := env.connect(t)
	helloNS(t, conn, "c", "open")
	resp := enterAutoPool(t, conn) // ad-hoc create, non-lockdown declared project
	if got := resp.Payload["status"]; got != "ok" {
		t.Fatalf("ad-hoc creation should be allowed in a non-lockdown declared project, got %#v", resp.Payload)
	}
}

// --- credential → Project binding ---

func boundProject(id string) starfish.ProjectInput {
	return starfish.ProjectInput{
		ID:   id,
		Keys: []starfish.ProjectKey{{"type": "shared-secret", "secret": "s3cr3t"}},
	}
}

func TestCredentialBindingOverridesDeclared(t *testing.T) {
	env := newProjectEnv(t, func(s starfish.ProjectStore) {
		s.Create(boundProject("bound"))
	})

	conn := env.connect(t)
	// Declare nothing; the credential binds the connection to "bound".
	welcome := helloAuth(t, conn, "c", "", map[string]any{"type": "shared-secret", "secret": "s3cr3t"})
	if got := welcome.Payload["project"]; got != "bound" {
		t.Fatalf("credential should bind connection to bound, got %v", got)
	}
}

func TestCredentialBindingMismatchForbidden(t *testing.T) {
	env := newProjectEnv(t, func(s starfish.ProjectStore) {
		s.Create(boundProject("bound"))
	})

	conn := env.connect(t)
	// Explicitly declaring a different Project than the credential binds to.
	welcome := helloAuth(t, conn, "c", "other", map[string]any{"type": "shared-secret", "secret": "s3cr3t"})
	if code := errorCode(t, welcome); code != "project.forbidden" {
		t.Fatalf("expected project.forbidden on binding mismatch, got %q", code)
	}
}
