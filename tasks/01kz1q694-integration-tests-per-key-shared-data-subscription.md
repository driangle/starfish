---
id: "01kz1q694"
title: "Integration tests: per-key shared-data subscription filtering"
status: completed
priority: medium
effort: medium
phase: mvp
dependencies: ["76504"]
tags: ["testing", "data", "subscription"]
touches: ["sdk/typescript", "sdk/golang", "sdk/python", "sdk/swift", "sdk/jvm", "server/typescript", "server/golang", "server/python"]
created_at: 2026-08-02
completed_at: 2026-08-03
---

# Integration tests: per-key shared-data subscription filtering

## Objective

Add cross-implementation integration tests validating per-key shared-data
subscription filtering (§12.4/§12.5 of `protocol/spec/starfish-v0.1.md`) across
the existing SDK/server matrix. Extend the existing protocol integration test
suites (e.g. `01kx8aw7w`, `01kx8byv2`) rather than adding a new harness.

## Tasks

- [x] No-subscription firehose: a client receives all `session`-scoped changes
- [x] Exact-key: a subscribed client receives only its subscribed key
- [x] Prefix: a client subscribed to `sketch/` receives `sketch/a` but not `score`
- [x] Unsubscribe specific key, and unsubscribe-all clears filtering back to
      firehose
- [x] `data.invalid_subscription` returned for an empty subscribe
- [x] Re-subscribe required after reconnect (per-connection lifetime)

## Acceptance Criteria

- Tests run against the SDK/server pairs already covered by the integration
  suites and pass.
- Both the default firehose and the filtered paths are exercised.
- Depends on the server and SDK implementation tasks landing first.
