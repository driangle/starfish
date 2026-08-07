---
id: "01ky0fjsw"
phase: mvp
title: "Implement auth validation in the Go server"
status: completed
priority: medium
dependencies: ["01kxh8eby"]
tags: ["auth", "security", "go-server"]
touches: ["server/golang"]
created_at: 2026-07-20
completed_at: 2026-08-04
---

# Implement auth validation in the Go server

## Objective

Implement the optional authentication handshake defined in protocol spec
`protocol/spec/starfish-v0.1.md` §3.4 in the Go server (`servers/golang/`). Add a
pluggable validator so server-SDK users define custom auth logic, keep servers
without a validator fully backwards compatible, and ship a secure-by-default
built-in token validator.

## Tasks

> Note: the pluggable-validator seam had already landed as the `Authenticator`
> interface (`AuthRequest`/`AuthResult`, default `AllowAllAuthenticator`) wired
> into the fresh-connection branch and the `requireAuth` command gate. This task
> completed the remaining pieces on top of that design rather than introducing
> the parallel `AuthValidator func(AuthContext) bool` API originally sketched.

- [x] Pluggable validator on `Config`, default = auth off. Present as `Config.Authenticator` (`server.go`/`config.go`), defaulting to `AllowAllAuthenticator` in `DefaultConfig` (no credentials, declared project honored). `AuthRequest` carries the parsed hello `auth` object + declared project.
- [x] `Auth` field on `helloPayload` validated in the fresh-connection branch before `c.authenticated = true`: `AllowAll`/`Token` authenticators map no/`none` auth ⇒ `ErrAuthRequired` and bad token ⇒ `ErrAuthFailed`, sent as welcome-error frames via `NewErrorFrame(..., "client", "welcome", ...)`; a rejected client is never registered (already wired in `handler_connection.go`).
- [x] Resume branch left un-challenged (resumeToken is the credential).
- [x] Added `auth: { required: <bool> }` to the welcome payload — advertised centrally in `sendWelcome` via the optional `AuthAdvertiser` interface (`authRequired`).
- [x] Added exported `TokenAuthenticator` / `NewTokenAuthenticator(token)` using `crypto/subtle.ConstantTimeCompare` (the `Authenticator`-shaped equivalent of `TokenValidator`).
- [x] Tests: token authenticator rejects missing creds (`auth.required`), `type:none` (`auth.required`), wrong token (`auth.failed`), accepts correct token; gated command denied with `auth.required`; no-auth server accepts without creds; welcome advertises `auth.required`; unit test for `TokenAuthenticator`.

## Acceptance Criteria

- A Go server configured with a validator rejects unauthenticated/invalid clients with `auth.required`/`auth.failed` during the handshake; gated commands then fail with `auth.required`.
- A Go server with no validator accepts clients without credentials, unchanged.
- `go test ./...` passes in `servers/golang/`.
