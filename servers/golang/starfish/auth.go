package starfish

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
