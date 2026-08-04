package starfish_test

import (
	"testing"

	"github.com/driangle/starfish/servers/golang/starfish"
)

func tokenEnvelope(token string) map[string]any {
	return map[string]any{"type": "token", "token": token}
}

// --- token authenticator over the wire (§3.4.3) ---

func TestTokenAuthAcceptsValidToken(t *testing.T) {
	env := newAuthEnv(t, starfish.NewTokenAuthenticator("s3cret"))

	conn := env.connect(t)
	welcome := helloAuth(t, conn, "c", "", tokenEnvelope("s3cret"))

	if got := welcome.Payload["status"]; got != "ok" {
		t.Fatalf("expected ok welcome, got %v (%#v)", got, welcome.Payload)
	}
	if id, ok := welcome.Payload["clientId"].(string); !ok || id == "" {
		t.Fatalf("expected a clientId, got %#v", welcome.Payload["clientId"])
	}
}

func TestTokenAuthRejectsMissingCreds(t *testing.T) {
	env := newAuthEnv(t, starfish.NewTokenAuthenticator("s3cret"))

	conn := env.connect(t)
	welcome := helloAuth(t, conn, "c", "", nil)

	if got := welcome.Payload["status"]; got != "error" {
		t.Fatalf("expected error welcome, got %v", got)
	}
	if code := errorCode(t, welcome); code != "auth.required" {
		t.Fatalf("expected auth.required, got %q", code)
	}
}

func TestTokenAuthRejectsNoneScheme(t *testing.T) {
	env := newAuthEnv(t, starfish.NewTokenAuthenticator("s3cret"))

	conn := env.connect(t)
	welcome := helloAuth(t, conn, "c", "", map[string]any{"type": "none"})

	if code := errorCode(t, welcome); code != "auth.required" {
		t.Fatalf("expected auth.required for type=none, got %q", code)
	}
}

func TestTokenAuthRejectsWrongToken(t *testing.T) {
	env := newAuthEnv(t, starfish.NewTokenAuthenticator("s3cret"))

	conn := env.connect(t)
	welcome := helloAuth(t, conn, "c", "", tokenEnvelope("wrong"))

	if got := welcome.Payload["status"]; got != "error" {
		t.Fatalf("expected error welcome, got %v", got)
	}
	if code := errorCode(t, welcome); code != "auth.failed" {
		t.Fatalf("expected auth.failed, got %q", code)
	}
}

// A rejected client is never registered, so a follow-up gated command is denied
// with auth.required (§3.4.3).
func TestGatedCommandDeniedWithoutAuth(t *testing.T) {
	env := newAuthEnv(t, starfish.NewTokenAuthenticator("s3cret"))

	conn := env.connect(t)
	if code := errorCode(t, helloAuth(t, conn, "c", "", nil)); code != "auth.required" {
		t.Fatalf("expected auth.required at handshake, got %q", code)
	}

	// Now attempt a gated command on the unauthenticated connection.
	resp := joinSession(t, conn, "lobby")
	if code := errorCode(t, resp); code != "auth.required" {
		t.Fatalf("expected gated command to fail with auth.required, got %q", code)
	}
}

// --- backwards compatibility: no validator ---

func TestNoAuthenticatorAcceptsWithoutCreds(t *testing.T) {
	env := newTestEnv(t) // default AllowAll authenticator

	conn := env.connect(t)
	welcome := hello(t, conn, "c")

	if got := welcome.Payload["status"]; got != "ok" {
		t.Fatalf("expected ok welcome without creds, got %v", got)
	}
}

// --- welcome advertises auth.required (§3.4.2) ---

func TestWelcomeAdvertisesAuthRequired(t *testing.T) {
	env := newAuthEnv(t, starfish.NewTokenAuthenticator("s3cret"))

	conn := env.connect(t)
	welcome := helloAuth(t, conn, "c", "", tokenEnvelope("s3cret"))

	if required := welcomeAuthRequired(t, welcome); !required {
		t.Fatal("expected auth.required=true with a token authenticator")
	}
}

func TestWelcomeAdvertisesAuthNotRequired(t *testing.T) {
	env := newTestEnv(t) // default AllowAll authenticator

	conn := env.connect(t)
	welcome := hello(t, conn, "c")

	if required := welcomeAuthRequired(t, welcome); required {
		t.Fatal("expected auth.required=false with the default authenticator")
	}
}

func welcomeAuthRequired(t *testing.T, welcome *starfish.Frame) bool {
	t.Helper()
	authObj, ok := welcome.Payload["auth"].(map[string]any)
	if !ok {
		t.Fatalf("welcome missing auth object: %#v", welcome.Payload)
	}
	required, _ := authObj["required"].(bool)
	return required
}

// --- TokenAuthenticator unit behavior ---

func TestTokenAuthenticatorUnit(t *testing.T) {
	auth := starfish.NewTokenAuthenticator("expected")

	if !auth.RequiresAuth() {
		t.Error("TokenAuthenticator should require auth")
	}

	cases := []struct {
		name     string
		req      starfish.AuthRequest
		wantOK   bool
		wantCode string
	}{
		{"valid", starfish.AuthRequest{Auth: map[string]any{"token": "expected"}, Project: "p"}, true, ""},
		{"wrong", starfish.AuthRequest{Auth: map[string]any{"token": "nope"}}, false, "auth.failed"},
		{"missing", starfish.AuthRequest{Auth: map[string]any{}}, false, "auth.required"},
		{"nil-auth", starfish.AuthRequest{}, false, "auth.required"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := auth.Authenticate(tc.req)
			if res.OK != tc.wantOK {
				t.Fatalf("OK = %v, want %v", res.OK, tc.wantOK)
			}
			if res.Code != tc.wantCode {
				t.Errorf("Code = %q, want %q", res.Code, tc.wantCode)
			}
			if tc.wantOK && res.Project != "p" {
				t.Errorf("Project = %q, want p", res.Project)
			}
		})
	}
}
