package starfish

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"nhooyr.io/websocket"
)

// --- Auth envelope construction (§3.4.1) ---

func TestNewHelloFrame_Token(t *testing.T) {
	var gen idGenerator
	opts := &ClientOptions{
		Server: "ws://localhost:8000",
		Auth:   &AuthOptions{Type: "token", Token: "tok_secret"},
	}

	f := newHelloFrame(&gen, opts)

	auth := f.Payload["auth"].(map[string]any)
	if auth["type"] != "token" {
		t.Errorf("auth.type = %v, want token", auth["type"])
	}
	if auth["token"] != "tok_secret" {
		t.Errorf("auth.token = %v, want tok_secret", auth["token"])
	}
}

func TestNewHelloFrame_OmitsEmptyToken(t *testing.T) {
	var gen idGenerator

	// The default (no Auth) envelope must not carry an empty token field.
	f := newHelloFrame(&gen, &ClientOptions{Server: "ws://localhost:8000"})
	auth := f.Payload["auth"].(map[string]any)
	if auth["type"] != "none" {
		t.Errorf("auth.type = %v, want none", auth["type"])
	}
	if _, ok := auth["token"]; ok {
		t.Errorf("empty token should be omitted, got %v", auth["token"])
	}
}

func TestNewHelloFrame_CustomSchemeFields(t *testing.T) {
	var gen idGenerator
	opts := &ClientOptions{
		Server: "ws://localhost:8000",
		Auth: &AuthOptions{
			Type:   "shared-secret",
			Fields: map[string]any{"secret": "hunter2"},
		},
	}

	f := newHelloFrame(&gen, opts)

	auth := f.Payload["auth"].(map[string]any)
	if auth["type"] != "shared-secret" {
		t.Errorf("auth.type = %v, want shared-secret", auth["type"])
	}
	if auth["secret"] != "hunter2" {
		t.Errorf("auth.secret = %v, want hunter2", auth["secret"])
	}
	if _, ok := auth["token"]; ok {
		t.Error("token should be omitted for a non-token scheme")
	}
}

// --- Welcome-error frame surfaces the auth.* code (§3.4.3) ---

func TestParseWelcome_AuthRequired(t *testing.T) {
	assertWelcomeAuthCode(t, "auth.required")
}

func TestParseWelcome_AuthFailed(t *testing.T) {
	assertWelcomeAuthCode(t, "auth.failed")
}

func assertWelcomeAuthCode(t *testing.T, code string) {
	t.Helper()
	f := &Frame{
		Header: Header{ID: "msg_1", Resource: "client", Method: "welcome", Kind: "response"},
		Payload: map[string]any{
			"status": "error",
			"error": map[string]any{
				"code":    code,
				"message": "auth rejected",
				"retry":   false,
			},
		},
	}

	w, err := parseWelcome(f)
	if w != nil {
		t.Error("expected nil welcome on error")
	}
	var sfErr *Error
	if !errors.As(err, &sfErr) {
		t.Fatalf("expected *Error, got %T", err)
	}
	if string(sfErr.Code) != code {
		t.Errorf("Code = %v, want %v", sfErr.Code, code)
	}
}

// --- Full connect flow against an auth-required mock server (§3.4.3) ---

func TestConnect_ValidToken_Succeeds(t *testing.T) {
	srv := newAuthServer(t, "good_token")
	defer srv.Close()

	client := newAuthClient(srv.URL, &AuthOptions{Type: "token", Token: "good_token"})
	defer client.Disconnect(context.Background())

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err := client.Connect(ctx); err != nil {
		t.Fatalf("Connect with valid token failed: %v", err)
	}
	if client.State() != Connected {
		t.Errorf("state = %v, want connected", client.State())
	}
}

func TestConnect_MissingToken_AuthRequired(t *testing.T) {
	srv := newAuthServer(t, "good_token")
	defer srv.Close()

	// No Auth provided at all.
	client := newAuthClient(srv.URL, nil)
	defer client.Disconnect(context.Background())

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	err := client.Connect(ctx)
	if err == nil {
		t.Fatal("expected Connect to fail without credentials")
	}
	var sfErr *Error
	if !errors.As(err, &sfErr) {
		t.Fatalf("expected *Error, got %T (%v)", err, err)
	}
	if sfErr.Code != "auth.required" {
		t.Errorf("Code = %v, want auth.required", sfErr.Code)
	}
}

func TestConnect_InvalidToken_AuthFailed(t *testing.T) {
	srv := newAuthServer(t, "good_token")
	defer srv.Close()

	client := newAuthClient(srv.URL, &AuthOptions{Type: "token", Token: "wrong_token"})
	defer client.Disconnect(context.Background())

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	err := client.Connect(ctx)
	if err == nil {
		t.Fatal("expected Connect to fail with an invalid token")
	}
	var sfErr *Error
	if !errors.As(err, &sfErr) {
		t.Fatalf("expected *Error, got %T (%v)", err, err)
	}
	if sfErr.Code != "auth.failed" {
		t.Errorf("Code = %v, want auth.failed", sfErr.Code)
	}
}

// newAuthClient builds a client for the auth mock server. Reconnection is
// disabled so a rejected/closed handshake does not spawn retry loops.
func newAuthClient(httpURL string, auth *AuthOptions) *Client {
	wsURL := "ws" + strings.TrimPrefix(httpURL, "http")
	return NewClient(ClientOptions{
		Server:    wsURL,
		Auth:      auth,
		Reconnect: &ReconnectOptions{Enabled: false},
	})
}

// newAuthServer stands up a WebSocket server that requires the given token: it
// validates the hello's auth envelope and replies with a welcome or an
// auth.required/auth.failed welcome-error frame (§3.4.3).
func newAuthServer(t *testing.T, validToken string) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ws, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer ws.Close(websocket.StatusNormalClosure, "")

		ctx := r.Context()
		_, data, err := ws.Read(ctx)
		if err != nil {
			return
		}
		hello, err := unmarshalFrame(data)
		if err != nil {
			return
		}

		reply, ok := authReply(hello, validToken)
		out, err := marshalFrame(reply)
		if err != nil {
			return
		}
		if err := ws.Write(ctx, websocket.MessageText, out); err != nil {
			return
		}
		if !ok {
			return // rejected: no further frames expected
		}
		// Accepted: keep the connection open, draining heartbeats until the
		// client disconnects.
		for {
			if _, _, err := ws.Read(ctx); err != nil {
				return
			}
		}
	}))
}

// authReply builds the welcome (or welcome-error) response for a hello frame.
// The bool reports whether the handshake was accepted.
func authReply(hello *Frame, validToken string) (*Frame, bool) {
	header := Header{
		V:        1,
		ID:       "welcome_1",
		Resource: "client",
		Method:   "welcome",
		Kind:     "response",
		ReplyTo:  hello.Header.ID,
	}

	token := ""
	if auth, ok := hello.Payload["auth"].(map[string]any); ok {
		token, _ = auth["token"].(string)
	}

	switch {
	case token == "":
		return errorFrame(header, "auth.required", "Authentication required."), false
	case token != validToken:
		return errorFrame(header, "auth.failed", "Authentication failed."), false
	default:
		return &Frame{
			Header: header,
			Payload: map[string]any{
				"status":   "ok",
				"version":  float64(1),
				"clientId": "client_authed",
			},
		}, true
	}
}

func errorFrame(header Header, code, message string) *Frame {
	return &Frame{
		Header: header,
		Payload: map[string]any{
			"status": "error",
			"error": map[string]any{
				"code":     code,
				"resource": "client",
				"message":  message,
				"retry":    false,
			},
		},
	}
}
