---
id: "01kz1q690"
title: "TypeScript server: per-key shared-data subscription"
status: completed
priority: medium
effort: medium
phase: mvp
dependencies: ["76504"]
tags: ["server", "data", "subscription"]
touches: ["server/typescript"]
created_at: 2026-08-02
completed_at: 2026-08-03
---

# TypeScript server: per-key shared-data subscription


## Objective

Implement per-key shared-data subscription in the TypeScript server per §12.4/§12.5 of
`protocol/spec/starfish-v0.1.md`. Handle `data/subscribe` and `data/unsubscribe`,
and filter `data/changed` fan-out by each connection's subscription set.

## Tasks

- [x] Handle `data/subscribe` (union of `keys`/`prefixes`); reject empty with
      `data.invalid_subscription`
- [x] Handle `data/unsubscribe` (remove keys/prefixes; empty payload clears all;
      idempotent)
- [x] Track subscriptions per connection; clear on disconnect
- [x] Filter `session`-scoped `data/changed`: no subscriptions => firehose;
      otherwise deliver only exact-key or prefix matches
- [x] Unit/integration tests for firehose, exact-key, prefix, and unsubscribe-all

## Acceptance Criteria

- A subscribed client receives `data/changed` only for matching keys.
- A client with no subscriptions still receives all `session`-scoped changes.
- `self`-scoped values are never fanned out.
- `data.invalid_subscription` returned when neither keys nor prefixes are given.
