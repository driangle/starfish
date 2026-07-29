package starfish

// Authentication seam (protocol spec §3.4, §3.4.6).
//
// Authentication and namespace isolation (§3.5) are separate concerns. The
// protocol defines the opaque auth envelope and the point where a
// server-supplied authenticator runs; it does NOT prescribe a credential
// scheme. An authenticator validates the credential (if any) and resolves the
// effective namespace — it MAY derive/override the namespace from the
// credential, or simply honor the client's declared value.
//
// The default is allow-all: no credentials required, declared namespace honored.

// AuthRequest is passed to an Authenticator during the handshake.
type AuthRequest struct {
	// Auth is the opaque auth envelope from the hello payload, if any.
	Auth map[string]any
	// Namespace is the namespace the client declared (or "default" when omitted).
	Namespace string
}

// AuthResult is returned by an Authenticator.
type AuthResult struct {
	// OK reports whether the client is admitted.
	OK bool
	// Namespace is the effective namespace to bind the connection to when OK.
	Namespace string
	// Code is the rejection error code when not OK: ErrAuthRequired,
	// ErrAuthFailed, or ErrNamespaceForbidden.
	Code string
}

// Authenticator validates credentials and resolves the effective namespace.
type Authenticator interface {
	Authenticate(req AuthRequest) AuthResult
}

// AllowAllAuthenticator requires no credentials and honors the declared namespace.
type AllowAllAuthenticator struct{}

// Authenticate admits every client, binding it to its declared namespace.
func (AllowAllAuthenticator) Authenticate(req AuthRequest) AuthResult {
	ns := req.Namespace
	if ns == "" {
		ns = DefaultNamespace
	}
	return AuthResult{OK: true, Namespace: ns}
}
