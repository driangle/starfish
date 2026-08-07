---
title: "Add error code coverage integration tests"
id: "01kxjcjqg"
status: completed
priority: medium
type: chore
tags: ["testing", "protocol"]
touches: ["protocol", "server/golang", "server/typescript", "server/python"]
created_at: "2026-07-15"
completed_at: 2026-07-26
---

# Add error code coverage integration tests

## Objective

The protocol defines 16 error codes but only 4 are tested (`protocol.unsupported_version`, `protocol.invalid_frame`, `session.not_found`, `client.not_found`). Add coverage for the remaining error paths to ensure both servers handle them correctly.

## Scope note (revised during execution)

Investigation of all three server implementations (Go, TypeScript, **Python** — all run by
the shared integration suite) found that most of the requested codes were **declared but
never emitted** by any handler. Per the owner's direction ("implement what's practically
reachable in the harness; remove what's unrealistic; if a code is possible in one server it
must be possible in all"), the scope was redefined:

- **Implemented + tested** (reachable, config-free, symmetric across all 3 servers):
  `topic.not_subscribed` (new behavior — error on unsubscribe when not subscribed),
  `payload.too_large` (+ added the missing oversized-`client.meta` check to the Go server
  for parity with TS/Python), and `data.invalid_op`.
- **Removed from the protocol + all 3 servers** (unreachable / impossible): `session.full`
  (no capacity concept), `rate_limited` (no limiter), `resume.invalid` + `resume.expired`
  (failed resume intentionally falls through to a fresh connection per spec §3.4.4),
  `data.forbidden` (self-scope data is keyed by the caller — a client can't address another
  client's data).
- **Deferred to a future auth task**: `auth.required`, `auth.failed` (need an auth backend
  the harness can't configure). Constants left in place.

## Tasks

- [x] `auth.required` — deferred to the future auth task (constant kept)
- [x] `auth.failed` — deferred to the future auth task (constant kept)
- [x] `session.full` — removed from protocol + all 3 servers (no capacity concept)
- [x] `topic.not_subscribed` — implemented in all 3 servers + integration & unit tests
- [x] `rate_limited` — removed from protocol + all 3 servers (no limiter)
- [x] `payload.too_large` — integration test added; Go `client.meta` parity check added
- [x] `resume.expired` (+ `resume.invalid`) — removed (failed resume falls through to fresh)
- [x] `data.invalid_op` — integration test added
- [x] `data.forbidden` — removed from protocol + all 3 servers (impossible by construction)
- [x] Verify tests pass against Go, TypeScript, **and Python** servers

## Acceptance Criteria

- Every requested error code is either covered by an integration test that asserts the exact
  code, or removed from the protocol as unreachable, or explicitly deferred (auth).
- New integration tests (`tests/integration/src/error-codes.test.ts`) assert the correct
  error code and pass against all three server implementations (99/99 each).
- Servers stay consistent: any code reachable in one server is reachable in all.
