---
id: "01kz1rmxz"
title: "Protocol integration tests: retained topics and join snapshot"
status: pending
priority: high
effort: medium
phase: mvp
dependencies: ["76508"]
tags: ["integration", "topic", "retain", "snapshot"]
created_at: 2026-08-02
---

# Protocol integration tests: retained topics and join snapshot

## Objective

Add protocol integration tests covering retained topics (§8.4) and the join-time
state snapshot (§6.5), run against the server matrix (TypeScript, Go, Python).

## Tasks

- [ ] Retained value is delivered to a late subscriber as a `topic/message` with
      `header.retained: true`, after the subscribe response
- [ ] A `retain: true` publish with `null` payload clears the retained value
      (subsequent subscribers receive nothing)
- [ ] A non-retained publish is not cached (late subscriber receives nothing)
- [ ] `session/join` response includes peers' current `presence`
- [ ] `snapshot.data` manifest mode returns `{ key, version }` for
      `session`-scoped keys; `values` mode returns `{ key, version, data }`
- [ ] `self`-scoped values are excluded from the snapshot
- [ ] `welcome.topics.retain` is advertised
- [ ] Wire the above into the existing cross-server integration harness

## Acceptance Criteria

- The suite passes against the TypeScript, Go, and Python servers.
- Retained delivery, retain-clear, presence sync, and both snapshot modes are
  each asserted.

