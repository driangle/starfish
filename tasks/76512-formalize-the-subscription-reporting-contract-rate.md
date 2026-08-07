---
id: "76512"
title: "Formalize the subscription reporting contract (rate bounds + version filters)"
status: pending
dependencies: []
tags: []
touches: ["protocol"]
sync_source: github
external_id: "14"
phase: mvp-follow-up
---

## Context

Drawn from **Matter's subscription model**, which makes reporting a two-sided contract: the subscriber declares `MinIntervalFloor` (anti-flood) and `MaxIntervalCeiling` (liveness/keepalive), and data-version filters let a re-subscribe skip anything unchanged.

## Current state

Starfish already has the ingredients, but they are one-directional or implicit:

- The `latest` coalescing tier (§5) and the ~20 Hz presence throttle (§11) are **server policy**, not negotiated by the subscriber.
- Shared data already carries a monotonic per-key `version` with `expectedVersion` optimistic concurrency (§12), but it is not used for subscriptions.
- On resume/resubscribe (§3.3) there is no mechanism to avoid redelivering unchanged state.

## Proposal

- Let `topic/subscribe` (and presence subscriptions) carry **rate bounds** (min/max interval) instead of leaving throttling entirely to server policy.
- Reuse the existing per-key `version` (§12) as a **subscription/resubscribe filter**, so a resume does not redeliver unchanged state.

## Notes

Both are small additions on top of primitives Starfish already has.

---
Source: https://github.com/driangle/starfish/issues/14
