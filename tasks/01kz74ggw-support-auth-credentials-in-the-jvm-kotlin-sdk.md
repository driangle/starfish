---
id: "01kz74ggw"
title: "Support auth credentials in the JVM/Kotlin SDK"
status: completed
priority: medium
phase: mvp
dependencies: ["01kxh8eby"]
tags: ["auth", "security", "jvm-sdk"]
touches: ["sdk/jvm", "docs"]
created_at: 2026-08-04
completed_at: 2026-08-07
---

# Support auth credentials in the JVM/Kotlin SDK

## Objective

Bring the JVM/Kotlin SDK (`sdks/jvm/`) to parity with the other client SDKs on
the auth handshake from protocol spec `protocol/spec/starfish-v0.1.md` §3.4: send
credentials in `client.hello` and surface `auth.required`/`auth.failed`
rejections clearly.

**The option exists but auth is currently non-functional** — `AuthConfig`
(`Options.kt:42`) accepts a `token`, but the handshake builder
(`HelloPayload.kt:34`) serializes only `type` and drops the token, so
`{"type":"token"}` is sent with no credential. This is the JVM counterpart to
the completed per-SDK auth tasks (TypeScript `01ky0fjt8`, Go `01ky0fjte`, Python
`01ky0fjtb`, Swift `01ky0fjth`).

## Tasks

- [x] Fix `HelloPayload.kt:34` to serialize the `token` when present (mirror the wire shape from the other SDKs: emit `{ "type": ..., "token": ... }`, defaulting to `{ "type": "none" }` when no auth is configured).
- [x] Surface `auth.required`/`auth.failed` to the caller. Confirm welcome-error frames (`resource: "client"`, `payload.status: "error"`) are detected and `payload.error.code` reaches the caller via `StarfishException.code` (compare against the Swift fix in `01ky0fjth`, which addressed the same class of bug). Consider adding named server-error-code constants/enum since the JVM SDK currently only exposes the raw code string. — surfacing path already worked (`PendingRequests.resolve` → `toException` → `StarfishException.code`); reused existing `ServerErrorCode` constants (`AUTH_REQUIRED`/`AUTH_FAILED`).
- [x] Test: connect with a valid token to an auth-required server succeeds; connect without a token throws surfacing `auth.required`; an invalid token surfaces `auth.failed`. Mirror `AuthHandshakeTests` from the other SDKs. — added `AuthHandshakeTest.kt` (unit-level via `MockWebSocketTransport`, matching Swift/TS/Python).

## Acceptance Criteria

- A client can pass an auth token and connect to an auth-required server; a missing/invalid token throws surfacing the correct `auth.*` code.
- The JVM/Kotlin SDK's test suite passes.

## Notes

The JVM SDK also lags the others in unrelated ways spotted during the auth-docs
task (still uses `namespace` rather than `project` in `Options.kt`, no
server-error-code enum). Those are out of scope here but may warrant a separate
"bring JVM SDK to parity" task. Once this lands, update the JVM/Kotlin warning in
`docs/guide/authentication.md` (which currently documents auth as not yet
supported there).
