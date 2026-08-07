---
id: "01ky0fjt5"
phase: mvp
title: "Implement auth validation in the Python server"
status: completed
priority: medium
dependencies: ["01kxh8eby"]
tags: ["auth", "security", "py-server"]
touches: ["server/python"]
created_at: 2026-07-20
completed_at: 2026-08-04
---

# Implement auth validation in the Python server

## Objective

Implement the optional authentication handshake defined in protocol spec
`protocol/spec/starfish-v0.1.md` §3.4 in the Python server
(`servers/python/`). Add a pluggable (sync or async) validator, keep
no-validator servers backwards compatible, and ship a secure-by-default token
validator.

## Tasks

- [x] ~~Add `auth_validator: Callable` to `StarfishConfig`~~ — superseded: dependency `01kxh8eby` already landed the richer `Authenticator`/`AuthRequest`/`AuthResult` seam (`auth.py`) and the `config.authenticator` field (default `AllowAllAuthenticator`, auth off). Reused it instead of adding a second, competing auth surface.
- [x] In `handler_connection.py` validate in `_handle_fresh_hello` before `client.authenticated = True`: no/`none` auth ⇒ `ERR_AUTH_REQUIRED`; validator false ⇒ `ERR_AUTH_FAILED`; both via `create_error_frame(..., "client", "welcome")`, client not registered. (Sync validation was already present; split into `_complete_fresh_hello` for the async path.)
- [x] Support an async validator: `authenticate` may return `AuthResult | Awaitable[AuthResult]`; awaitable results finish on an `asyncio.create_task` (dispatch stays sync; responses go via `client.send_frame`). Resume left un-challenged.
- [x] Add `auth: { "required": <bool> }` to the welcome payload, sourced from `authenticator.required`.
- [x] Ship a secure-by-default token validator: `TokenAuthenticator(expected)` in `auth.py` using `hmac.compare_digest` (named for consistency with `AllowAllAuthenticator`; delivers the `token_validator(expected)` intent).
- [x] Tests in `tests/test_handler_connection.py`: rejects missing creds/`none`, rejects wrong token, accepts correct token, async-authenticator path, no-validator backwards-compat; unit-tests for `TokenAuthenticator`.

## Acceptance Criteria

- A configured server rejects unauthenticated/invalid clients with `auth.required`/`auth.failed`; a server with no validator is unchanged.
- The Python server test suite passes.
