---
id: "01kz3r7tz"
title: "SDKs: recover client state on failed resume (resumed:false)"
status: pending
priority: medium
effort: medium
phase: mvp-follow-up
dependencies: []
tags: ["sdk", "resilience", "reconnect"]
touches: ["sdk/typescript", "sdk/python", "sdk/golang", "sdk/swift", "sdk/jvm"]
created_at: 2026-08-03
---

# SDKs: recover client state on failed resume (resumed:false)

## Objective

Handle the `resumed: false` reconnection path defined in §3.3 of
`protocol/spec/starfish-v0.1.md`. On a successful resume (`resumed: true`) the
server restores the client's session memberships, pool memberships, topic
subscriptions, and presence, so the SDK only needs to replay the things that are
*not* restored (per-key data subscriptions per §12.4, and RTC peer connections).
But when the resume token is invalid or the resume window has expired, the server
issues a **fresh** welcome (new `clientId`, `resumed: false`) with **no prior
state**, and per §3.3 the client "must re-join sessions, re-enter pools, and
re-subscribe."

Today no SDK acts on `resumed: false`: the connection silently comes back with an
empty server-side state while the SDK still believes it is joined/subscribed.
This is a cross-SDK gap (TS, Go, Python, Swift, JVM) and should be addressed
consistently.

## Context / prior art

- Swift already gates data re-subscription on `resumed: true`
  (`StarfishClient.handleWelcome`), so data subs no longer misfire against a
  destroyed session on a failed resume — but nothing yet *rebuilds* state on
  `resumed: false`. See task `01kz1q693`.
- Go re-subscribes data **unconditionally** in `reconnectLoop`
  (`sdks/golang/starfish/client.go`) and should adopt the same `resumed` gate for
  parity.
- The welcome carries `resumed`, and on success echoes `sessions: [...]` and
  `pools: [...]` the SDK can reconcile against.

## Open design questions

- **Auto-recover vs. surface an event?** Silently re-joining is convenient but
  risky for pools: auto re-entering a matchmaking pool can double-match a client.
  Decide per-resource whether the SDK re-establishes automatically or emits a
  "state lost, re-join required" signal the app handles.
- **Session re-join needs the original join args** (name/role/meta/instance/
  create/snapshot). SDKs must remember the last successful join per session.
- Presence must be re-applied after re-join.

## Tasks

- [ ] Decide and document the recovery contract (auto vs. app-driven), per
      resource, and align it across SDKs
- [ ] Detect `resumed: false` on the reconnect welcome and reconcile local state
      against the (empty) server state
- [ ] Re-join sessions using remembered join args; re-apply presence
- [ ] Re-enter pools (or surface the decision to the app, per the contract)
- [ ] Re-subscribe topics and per-key data subscriptions after re-join
- [ ] Gate Go's data `resubscribe` on `resumed` for parity with Swift
- [ ] Tests per SDK covering both `resumed: true` (restore path) and
      `resumed: false` (rebuild path)

## Acceptance Criteria

- On `resumed: false`, the SDK re-establishes (or explicitly surfaces the loss
  of) session, pool, topic, and data state per the agreed contract — no SDK is
  left believing it holds state the server has discarded.
- On `resumed: true`, behavior is unchanged: only data subscriptions (and RTC)
  are replayed; sessions/pools/topics/presence are left to the server-side
  restore.
- Behavior is consistent across all SDKs.
