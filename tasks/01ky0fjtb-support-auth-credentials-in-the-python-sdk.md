---
id: "01ky0fjtb"
phase: mvp
title: "Support auth credentials in the Python SDK"
status: completed
priority: medium
dependencies: ["01kxh8eby"]
tags: ["auth", "security", "py-sdk"]
touches: ["sdk/python"]
created_at: 2026-07-20
completed_at: 2026-08-04
---

# Support auth credentials in the Python SDK

## Objective

Ensure the Python SDK (`sdks/python/`) supports the auth handshake from protocol
spec `protocol/spec/starfish-v0.1.md` §3.4: send credentials in `client.hello`
and surface `auth.required`/`auth.failed` rejections clearly.

## Tasks

- [x] Confirmed `auth` is sent in `_do_handshake` (`{"type": auth.type, "token": auth.token}` when configured, else `{"type": "none"}`). `AuthOptions(type, token)` already matches the TS SDK's `{ type, token? }` shape — no broadening needed.
- [x] Verified a welcome-error frame rejects the handshake via `pending.resolve` raising `StarfishRequestError`. Added tests asserting the surfaced `auth.required`/`auth.failed` codes.
- [x] Tests added in `tests/test_connection_handshake.py` (`TestHandshakeAuth` + `AuthFakeWebSocket`): valid token connects; missing token ⇒ `auth.required`; wrong token ⇒ `auth.failed`; hello sends the auth envelope / `{"type": "none"}` when unconfigured.

## Acceptance Criteria

- A client can pass an auth token and connect to an auth-required server; a missing/invalid token raises with the correct `auth.*` code.
- The Python SDK test suite passes.
