---
id: "01kz1q6je"
title: "TypeScript SDK: shared-data subscribe/unsubscribe API"
status: completed
priority: medium
effort: small
phase: mvp
dependencies: ["76504"]
tags: ["sdk", "data", "subscription"]
touches: ["sdk/typescript"]
created_at: 2026-08-02
completed_at: 2026-08-03
---

# TypeScript SDK: shared-data subscribe/unsubscribe API


## Objective

Add shared-data subscribe/unsubscribe support to the TypeScript SDK per §12.4 of
`protocol/spec/starfish-v0.1.md`, and deliver `data/changed` events to callers
according to their subscriptions.

## Tasks

- [x] Public API to subscribe to data keys and/or prefixes (`session` scope)
- [x] Public API to unsubscribe specific keys/prefixes, and to clear all
- [x] Route incoming `data/changed` events to registered handlers
- [x] Re-subscribe on reconnect/resume (subscriptions are per-connection)
- [x] Tests covering exact-key, prefix, and unsubscribe

## Acceptance Criteria

- API shape matches the cross-SDK convention and the spec envelope.
- Handlers fire only for subscribed keys/prefixes once a subscription is active.
- Subscriptions are re-established after reconnect.
