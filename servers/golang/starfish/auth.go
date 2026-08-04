package starfish

import "crypto/subtle"

// Authentication seam (protocol spec §3.4, §3.4.6).
//
// Authentication and project isolation (§3.5) are separate concerns. The
// protocol defines the opaque auth envelope and the point where a
// server-supplied authenticator runs; it does NOT prescribe a credential
// scheme. An authenticator validates the credential (if any) and resolves the
// effective project — it MAY derive/override the project from the
// credential, or simply honor the client's declared value.
//
// The default is allow-all: no credentials required, declared project honored.

// AuthRequest is passed to an Authenticator during the handshake.
type AuthRequest struct {
	// Auth is the opaque auth envelope from the hello payload, if any.
	Auth map[string]any
	// Project is the project the client declared (or "default" when omitted).
	Project string
}

// AuthResult is returned by an Authenticator.
type AuthResult struct {
	// OK reports whether the client is admitted.
	OK bool
	// Project is the effective project to bind the connection to when OK.
	Project string
	// Code is the rejection error code when not OK: ErrAuthRequired,
	// ErrAuthFailed, or ErrProjectForbidden.
	Code string
}

// Authenticator validates credentials and resolves the effective project.
type Authenticator interface {
	Authenticate(req AuthRequest) AuthResult
}

// AuthAdvertiser is an optional interface an Authenticator may implement to
// advertise whether it requires credentials. The result is surfaced as
// auth.required in the welcome payload (§3.4.2). An Authenticator that does not
// implement it is advertised as not requiring credentials.
type AuthAdvertiser interface {
	RequiresAuth() bool
}

// authRequired reports the value to advertise as welcome auth.required for the
// given authenticator (§3.4.2).
func authRequired(a Authenticator) bool {
	adv, ok := a.(AuthAdvertiser)
	return ok && adv.RequiresAuth()
}

// AllowAllAuthenticator requires no credentials and honors the declared project.
type AllowAllAuthenticator struct{}

// Authenticate admits every client, binding it to its declared project.
func (AllowAllAuthenticator) Authenticate(req AuthRequest) AuthResult {
	ns := req.Project
	if ns == "" {
		ns = DefaultProject
	}
	return AuthResult{OK: true, Project: ns}
}

// TokenAuthenticator admits clients that present a matching bearer token in the
// auth envelope's "token" field (the conventional "token" scheme, §3.4.1). It
// honors the client's declared project. Missing credentials are rejected with
// auth.required and a non-matching token with auth.failed; the comparison is
// constant-time to avoid leaking the token through timing (§3.4.5).
type TokenAuthenticator struct {
	expected string
}

// NewTokenAuthenticator returns an Authenticator that requires the given bearer
// token.
func NewTokenAuthenticator(token string) TokenAuthenticator {
	return TokenAuthenticator{expected: token}
}

// RequiresAuth reports that this authenticator requires credentials.
func (TokenAuthenticator) RequiresAuth() bool { return true }

// Authenticate validates the presented token in constant time.
func (a TokenAuthenticator) Authenticate(req AuthRequest) AuthResult {
	token, _ := req.Auth["token"].(string)
	if token == "" {
		return AuthResult{OK: false, Code: ErrAuthRequired}
	}
	if subtle.ConstantTimeCompare([]byte(token), []byte(a.expected)) != 1 {
		return AuthResult{OK: false, Code: ErrAuthFailed}
	}
	ns := req.Project
	if ns == "" {
		ns = DefaultProject
	}
	return AuthResult{OK: true, Project: ns}
}
