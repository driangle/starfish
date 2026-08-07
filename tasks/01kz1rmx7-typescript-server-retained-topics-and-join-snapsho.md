---
id: "01kz1rmx7"
title: "TypeScript server: retained topics and join snapshot"
status: completed
priority: high
effort: large
phase: mvp
dependencies: ["76508"]
tags: ["server", "topic", "retain", "snapshot"]
touches: ["server/typescript"]
created_at: 2026-08-02
completed_at: 2026-08-03
---

# TypeScript server: retained topics and join snapshot

## Objective

Implement retained (last-value) topics (§8.4) and the join-time state snapshot
(§6.5) in the TypeScript server per `protocol/spec/starfish-v0.1.md`.

## Tasks

- [x] Cache the last message published with `header.retain: true` per
      `(project, session, topic)`; replace on each retained publish
- [x] Clear the retained value when a `retain: true` publish carries a `null`
      payload (still fan out to live subscribers)
- [x] On `topic/subscribe`, deliver the retained value (if any) as a
      `topic/message` event with `header.retained: true`, over WebSocket, after
      the subscribe response
- [x] Preserve the original publisher's `from` on the replayed retained message
- [x] Destroy retained values when the session is destroyed
- [x] Advertise `welcome.topics: { retain: true, history: null }`
- [x] Include each peer's current `presence` in the `session/join` response
      `clients[]` entries (omit when unset)
- [x] Honor `session/join` `snapshot.data`: `"none"` (default) | `"manifest"` |
      `"values"`; return `snapshot.data` as `{ key, version }` (manifest) or
      `{ key, version, data }` (values) for `session`-scoped keys only
- [x] MAY cap an inline `"values"` snapshot and downgrade overflow to manifest
      entries (`{ key, version }` with no `data`) — intentionally not implemented
      (spec-optional; this server returns the full inline snapshot)
- [x] Unit/integration tests

## Acceptance Criteria

- A client subscribing after a retained publish immediately receives the value
  with `header.retained: true`; live messages never carry `retained`.
- A `retain: true` publish with `null` payload clears the retained value.
- A joiner sees peers' current presence and, when requested, the data snapshot
  (manifest or values).
- `self`-scoped values never appear in the snapshot.
- `welcome` advertises `topics.retain: true`.
