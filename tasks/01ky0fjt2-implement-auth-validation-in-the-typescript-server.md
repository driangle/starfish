---
id: "01ky0fjt2"
phase: mvp
title: "Implement auth validation in the TypeScript server"
status: completed
priority: medium
dependencies: ["01kxh8eby"]
tags: ["auth", "security", "ts-server"]
touches: ["server/typescript"]
created_at: 2026-07-20
completed_at: 2026-08-04
---

# Implement auth validation in the TypeScript server

## Objective

Implement the optional authentication handshake defined in protocol spec
`protocol/spec/starfish-v0.1.md` §3.4 in the TypeScript server
(`servers/typescript/`). Add a pluggable (optionally async) validator, keep
no-validator servers backwards compatible, and ship a secure-by-default token
validator.

> **Note:** The TS server had already grown a richer `Authenticator` seam (matching
> the just-landed Go/Python servers) since this task was written, so the work
> followed that architecture rather than the stale `authValidator?` sketch below.
> `Authenticator` now carries a `required: boolean` flag and its `authenticate`
> may return `AuthResult | Promise<AuthResult>`. `TokenAuthenticator` (class,
> cross-SDK-consistent with Go/Python) replaces the proposed `tokenValidator`
> function.

- [x] Extend the `Authenticator` seam in `auth.ts`: `required: boolean` (advertised as `auth.required`) and an optionally-async `authenticate(): AuthResult | Promise<AuthResult>`. `AllowAllAuthenticator.required = false`. (`StarfishConfig.authenticator` already existed.)
- [x] In `handler_connection.ts` validate before `client.authenticated = true`: no/`none` auth ⇒ `ERR_AUTH_REQUIRED`; validator false ⇒ `ERR_AUTH_FAILED`; both via `createErrorFrame(..., "client", "welcome")`, client not registered.
- [x] Support async authenticators without changing `dispatch`'s signature: the sync path stays synchronous; a returned Promise finishes the handshake fire-and-forget (welcome/rejection via `sendFrame`), a rejected Promise ⇒ `auth.failed`. Resume left un-challenged (extracted to `handler_resume.ts`).
- [x] Add `auth: { required: <authenticator.required> }` to the welcome payload (`welcome.ts`).
- [x] Add exported `TokenAuthenticator(expected)` using `crypto.timingSafeEqual` (length-guarded), constant-time (§3.4.5).
- [x] Tests: `auth.test.ts` unit-tests `TokenAuthenticator`; `handler_connection.test.ts` covers rejects missing creds, rejects `none`, rejects wrong token, accepts correct token, welcome `auth.required` true/false, no-validator backwards-compat, and async-authenticator accept/reject/throw.

## Acceptance Criteria

- A configured server rejects unauthenticated/invalid clients with `auth.required`/`auth.failed`; a server with no validator is unchanged.
- `npm run check && npm run lint && npm run test` pass in `servers/typescript/`.
