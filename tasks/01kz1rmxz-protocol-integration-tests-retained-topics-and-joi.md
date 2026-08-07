---
id: "01kz1rmxz"
title: "Protocol integration tests: retained topics and join snapshot"
status: completed
priority: high
effort: medium
phase: mvp
dependencies: ["76508"]
tags: ["integration", "topic", "retain", "snapshot"]
touches: ["server/typescript", "server/golang", "server/python"]
created_at: 2026-08-02
completed_at: 2026-08-03
---

# Protocol integration tests: retained topics and join snapshot

## Objective

Add protocol integration tests covering retained topics (§8.4) and the join-time
state snapshot (§6.5), run against the server matrix (TypeScript, Go, Python).

## Tasks

- [x] Retained value is delivered to a late subscriber as a `topic/message` with
      `header.retained: true`, after the subscribe response
- [x] A `retain: true` publish with `null` payload clears the retained value
      (subsequent subscribers receive nothing)
- [x] A non-retained publish is not cached (late subscriber receives nothing)
- [x] `session/join` response includes peers' current `presence`
- [x] `snapshot.data` manifest mode returns `{ key, version }` for
      `session`-scoped keys; `values` mode returns `{ key, version, data }`
- [x] `self`-scoped values are excluded from the snapshot
- [x] `welcome.topics.retain` is advertised
- [x] Wire the above into the existing cross-server integration harness

## Acceptance Criteria

- The suite passes against the TypeScript, Go, and Python servers.
- Retained delivery, retain-clear, presence sync, and both snapshot modes are
  each asserted.

