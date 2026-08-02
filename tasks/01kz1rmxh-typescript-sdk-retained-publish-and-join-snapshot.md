---
id: "01kz1rmxh"
title: "TypeScript SDK: retained publish and join snapshot access"
status: pending
priority: high
effort: medium
phase: mvp
dependencies: ["76508"]
tags: ["sdk", "topic", "retain", "snapshot"]
created_at: 2026-08-02
---

# TypeScript SDK: retained publish and join snapshot access

## Objective

Expose retained publishing (§8.4) and join-snapshot access (§6.5) in the
TypeScript SDK per `protocol/spec/starfish-v0.1.md`.

## Tasks

- [ ] Add a `retain` option to the topic publish API so `retain: true` sets
      `header.retain`
- [ ] Surface `header.retained` on delivered topic messages so subscribe
      callbacks / observables can distinguish a catch-up retained value from a
      live publish
- [ ] Add a `snapshot` option to `join` (`{ data: "none" | "manifest" |
      "values" }`); default omits it (no data snapshot)
- [ ] Expose the join response snapshot: peers' current `presence` on the client
      list, and `snapshot.data` (manifest or values)
- [ ] Keep naming/behavior consistent with the other SDKs
- [ ] Tests

## Acceptance Criteria

- `publish(topic, data, { retain: true })` sets `header.retain: true`.
- A retained message delivered on subscribe is flagged to the application as
  retained.
- `join(..., { snapshot: { data: "values" } })` returns peer presence and the
  data snapshot.
- Public surface matches the cross-SDK convention.
