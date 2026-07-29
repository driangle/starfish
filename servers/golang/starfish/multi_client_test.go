package starfish_test

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/driangle/starfish/servers/golang/starfish"
	"nhooyr.io/websocket"
)

// --- helpers ---

// newAuthEnv builds a test env with a custom authenticator.
func newAuthEnv(t *testing.T, auth starfish.Authenticator) *testEnv {
	t.Helper()
	config := starfish.DefaultConfig()
	config.HeartbeatInterval = 5 * time.Second
	config.HeartbeatTimeout = 10 * time.Second
	config.ResumeTimeout = 500 * time.Millisecond
	config.Authenticator = auth
	hub := starfish.NewServer(config)
	server := httptest.NewServer(hub)
	t.Cleanup(func() { server.Close() })
	return &testEnv{hub: hub, server: server}
}

// helloNS performs a handshake declaring a namespace and returns the welcome.
func helloNS(t *testing.T, conn *websocket.Conn, name, namespace string) *starfish.Frame {
	t.Helper()
	payload := map[string]any{
		"versions": []int{1},
		"client":   map[string]any{"name": name, "role": "test"},
	}
	if namespace != "" {
		payload["namespace"] = namespace
	}
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "hello_1", Resource: "client", Method: "hello", Kind: "request", V: 1},
		Payload: payload,
	})
	return readFrame(t, conn)
}

// joinInstance joins a session with an explicit instance and returns the response.
func joinInstance(t *testing.T, conn *websocket.Conn, session, instance string) *starfish.Frame {
	t.Helper()
	payload := map[string]any{"create": true, "name": "c", "role": "test"}
	if instance != "" {
		payload["instance"] = instance
	}
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "join_1", Resource: "session", Method: "join", Kind: "request", Session: session},
		Payload: payload,
	})
	return readFrame(t, conn)
}

func clientCount(t *testing.T, joinResp *starfish.Frame) int {
	t.Helper()
	clients, ok := joinResp.Payload["clients"].([]any)
	if !ok {
		t.Fatalf("join response missing clients array: %#v", joinResp.Payload)
	}
	return len(clients)
}

func errorCode(t *testing.T, f *starfish.Frame) string {
	t.Helper()
	errObj, ok := f.Payload["error"].(map[string]any)
	if !ok {
		t.Fatalf("frame is not an error: %#v", f.Payload)
	}
	code, _ := errObj["code"].(string)
	return code
}

// --- welcome namespace ---

func TestWelcomeEchoesNamespace(t *testing.T) {
	env := newTestEnv(t)
	conn := env.connect(t)
	welcome := helloNS(t, conn, "c", "studio-42")
	if got := welcome.Payload["namespace"]; got != "studio-42" {
		t.Fatalf("expected namespace studio-42, got %v", got)
	}
}

func TestWelcomeNamespaceDefaults(t *testing.T) {
	env := newTestEnv(t)
	conn := env.connect(t)
	welcome := hello(t, conn, "c")
	if got := welcome.Payload["namespace"]; got != "default" {
		t.Fatalf("expected namespace default, got %v", got)
	}
}

// --- namespace isolation ---

func TestNamespaceIsolation(t *testing.T) {
	env := newTestEnv(t)

	a := env.connect(t)
	helloNS(t, a, "a", "ns-a")
	b := env.connect(t)
	helloNS(t, b, "b", "ns-b")

	aJoin := joinInstance(t, a, "lobby", "")
	bJoin := joinInstance(t, b, "lobby", "")

	if n := clientCount(t, aJoin); n != 1 {
		t.Fatalf("A should see only itself, saw %d", n)
	}
	if n := clientCount(t, bJoin); n != 1 {
		t.Fatalf("B should see only itself, saw %d", n)
	}

	sa := env.hub.GetSession("lobby", "ns-a", "default")
	sb := env.hub.GetSession("lobby", "ns-b", "default")
	if sa == nil || sb == nil {
		t.Fatal("both namespaced sessions should exist")
	}
	if sa == sb {
		t.Fatal("sessions in different namespaces must be distinct")
	}
}

func TestSameNamespaceMerges(t *testing.T) {
	env := newTestEnv(t)

	a := env.connect(t)
	helloNS(t, a, "a", "ns-a")
	b := env.connect(t)
	helloNS(t, b, "b", "ns-a")

	joinInstance(t, a, "lobby", "")
	bJoin := joinInstance(t, b, "lobby", "")

	if n := clientCount(t, bJoin); n != 2 {
		t.Fatalf("B should see 2 clients in shared namespace, saw %d", n)
	}
	// A receives a connected event for B.
	evt := readFrame(t, a)
	if evt.Header.Resource != "session" || evt.Header.Method != "connected" {
		t.Fatalf("A expected session/connected, got %s/%s", evt.Header.Resource, evt.Header.Method)
	}
}

// --- session instances ---

func TestInstancesAreDistinct(t *testing.T) {
	env := newTestEnv(t)

	a := env.connect(t)
	helloNS(t, a, "a", "ns-a")
	b := env.connect(t)
	helloNS(t, b, "b", "ns-a")

	aJoin := joinInstance(t, a, "show", "monday")
	bJoin := joinInstance(t, b, "show", "tuesday")

	if n := clientCount(t, aJoin); n != 1 {
		t.Fatalf("monday should see only itself, saw %d", n)
	}
	if n := clientCount(t, bJoin); n != 1 {
		t.Fatalf("tuesday should see only itself, saw %d", n)
	}
	if env.hub.GetSession("show", "ns-a", "monday") == env.hub.GetSession("show", "ns-a", "tuesday") {
		t.Fatal("different instances must be distinct sessions")
	}
}

func TestSameInstanceMerges(t *testing.T) {
	env := newTestEnv(t)

	a := env.connect(t)
	helloNS(t, a, "a", "ns-a")
	b := env.connect(t)
	helloNS(t, b, "b", "ns-a")

	joinInstance(t, a, "show", "monday")
	bJoin := joinInstance(t, b, "show", "monday")

	if n := clientCount(t, bJoin); n != 2 {
		t.Fatalf("same instance should merge, saw %d", n)
	}
}

func TestAmbiguousInstanceRejected(t *testing.T) {
	env := newTestEnv(t)

	a := env.connect(t)
	helloNS(t, a, "a", "ns-a")

	joinInstance(t, a, "show", "monday")
	second := joinInstance(t, a, "show", "tuesday")

	if code := errorCode(t, second); code != "session.ambiguous_instance" {
		t.Fatalf("expected session.ambiguous_instance, got %q", code)
	}
}

// --- pluggable authenticator ---

type forcedNamespaceAuth struct{ ns string }

func (a forcedNamespaceAuth) Authenticate(req starfish.AuthRequest) starfish.AuthResult {
	return starfish.AuthResult{OK: true, Namespace: a.ns}
}

func TestAuthenticatorOverridesNamespace(t *testing.T) {
	env := newAuthEnv(t, forcedNamespaceAuth{ns: "forced"})

	conn := env.connect(t)
	welcome := helloNS(t, conn, "c", "ignored")
	if got := welcome.Payload["namespace"]; got != "forced" {
		t.Fatalf("expected forced namespace, got %v", got)
	}

	joinInstance(t, conn, "lobby", "")
	if env.hub.GetSession("lobby", "forced", "default") == nil {
		t.Fatal("session should exist in forced namespace")
	}
	if env.hub.GetSession("lobby", "ignored", "default") != nil {
		t.Fatal("session must not exist in the ignored declared namespace")
	}
}

type denyNamespaceAuth struct{ blocked string }

func (a denyNamespaceAuth) Authenticate(req starfish.AuthRequest) starfish.AuthResult {
	if req.Namespace == a.blocked {
		return starfish.AuthResult{OK: false, Code: starfish.ErrNamespaceForbidden}
	}
	return starfish.AuthResult{OK: true, Namespace: req.Namespace}
}

func TestAuthenticatorDeniesNamespace(t *testing.T) {
	env := newAuthEnv(t, denyNamespaceAuth{blocked: "secret"})

	conn := env.connect(t)
	welcome := helloNS(t, conn, "c", "secret")
	if got := welcome.Payload["status"]; got != "error" {
		t.Fatalf("expected error welcome, got %v", got)
	}
	if code := errorCode(t, welcome); code != "namespace.forbidden" {
		t.Fatalf("expected namespace.forbidden, got %q", code)
	}
}

// --- pool isolation ---

func enterAutoPool(t *testing.T, conn *websocket.Conn) *starfish.Frame {
	t.Helper()
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "enter_1", Resource: "pool", Method: "enter", Kind: "request"},
		Payload: map[string]any{"pool": "lobby", "create": true, "groupSize": 2},
	})
	return readFrame(t, conn)
}

func TestPoolIsolationAcrossNamespaces(t *testing.T) {
	env := newTestEnv(t)

	a := env.connect(t)
	helloNS(t, a, "a", "ns-a")
	b := env.connect(t)
	helloNS(t, b, "b", "ns-b")

	enterAutoPool(t, a)
	enterAutoPool(t, b)

	pa := env.hub.GetPool("lobby", "ns-a")
	pb := env.hub.GetPool("lobby", "ns-b")
	if pa == nil || pb == nil {
		t.Fatal("both namespaced pools should exist")
	}
	if pa == pb {
		t.Fatal("pools in different namespaces must be distinct (no cross-namespace match)")
	}
}

func TestPoolMatchesWithinNamespace(t *testing.T) {
	env := newTestEnv(t)

	a := env.connect(t)
	helloNS(t, a, "a", "ns-a")
	b := env.connect(t)
	helloNS(t, b, "b", "ns-a")

	enterAutoPool(t, a) // enter response
	enterAutoPool(t, b) // enter response

	// Both receive a matched event once the pair completes.
	am := readFrame(t, a)
	if am.Header.Resource != "pool" || am.Header.Method != "matched" {
		t.Fatalf("A expected pool/matched, got %s/%s", am.Header.Resource, am.Header.Method)
	}
	bm := readFrame(t, b)
	if bm.Header.Resource != "pool" || bm.Header.Method != "matched" {
		t.Fatalf("B expected pool/matched, got %s/%s", bm.Header.Resource, bm.Header.Method)
	}
}
