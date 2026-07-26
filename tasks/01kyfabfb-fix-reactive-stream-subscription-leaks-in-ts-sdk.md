---
id: "01kyfabfb"
title: "Fix reactive stream subscription leaks in TS SDK"
status: pending
priority: high
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "bug", "ts-api-review"]
created_at: 2026-07-26
---

# Fix reactive stream subscription leaks in TS SDK

## Objective

Fix finding **H2** from the API review (`sdks/typescript/docs/api-review.md`).
`Messaging.messagesFrom$(peerId)` (`messaging.ts:28-36`) and `Events.events$(filter)`
(`events.ts:11-25`) each create a **new** `EventStream` and permanently
`subscribe()` to the parent with no teardown. The `Unsubscribe` returned to the
caller only detaches the caller's own listener; the internal bridge listener stays
on the parent forever, so repeated calls (a common per-peer / per-filter pattern)
grow listeners unboundedly. They are also inconsistent with the memoized `topic$`
(`topics.ts:102`) and `key$` (`data.ts:38`), where `topic$(x) === topic$(x)` but
`messagesFrom$(x) !== messagesFrom$(x)`.

## Tasks

- [ ] Memoize `messagesFrom$` by `peerId` (cache the derived stream) OR return a
      disposable whose unsubscribe also tears down the internal bridge subscription
- [ ] Apply the same fix to `events$(filter)` (keyed by a stable filter key, or
      disposable)
- [ ] Audit `topic$`/`key$` and any other `$` accessors for the same lifecycle wart
      (e.g. `subscribe(topic, cb)` callbacks not removed on `unsubscribe`)
- [ ] Add a regression test that calling the accessor N times does not accumulate N
      listeners on the parent stream (and that emissions still reach subscribers)
- [ ] Run the SDK verification suite (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- No derived-stream accessor leaks listeners on the parent stream across repeated calls
- Stream identity/memoization behavior is consistent across `messagesFrom$`,
  `events$`, `topic$`, `key$` (documented if intentionally divergent)
- A test proves listeners do not accumulate; all four SDK checks pass
