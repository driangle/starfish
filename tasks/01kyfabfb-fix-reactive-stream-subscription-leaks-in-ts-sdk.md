---
id: "01kyfabfb"
title: "Fix reactive stream subscription leaks in TS SDK"
status: completed
priority: high
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "bug", "ts-api-review"]
touches: ["sdk/typescript"]
created_at: 2026-07-26
completed_at: 2026-07-29
---

# Fix reactive stream subscription leaks in TS SDK

## Objective

Fix finding **H2** from the API review (`docs/internal/api-reviews/2026-07-26-ts-sdk.md`).
`Messaging.messagesFrom$(peerId)` (`messaging.ts:28-36`) and `Events.events$(filter)`
(`events.ts:11-25`) each create a **new** `EventStream` and permanently
`subscribe()` to the parent with no teardown. The `Unsubscribe` returned to the
caller only detaches the caller's own listener; the internal bridge listener stays
on the parent forever, so repeated calls (a common per-peer / per-filter pattern)
grow listeners unboundedly. They are also inconsistent with the memoized `topic$`
(`topics.ts:102`) and `key$` (`data.ts:38`), where `topic$(x) === topic$(x)` but
`messagesFrom$(x) !== messagesFrom$(x)`.

## Tasks

- [x] Memoize `messagesFrom$` by `peerId` (cache the derived stream) OR return a
      disposable whose unsubscribe also tears down the internal bridge subscription
- [x] Apply the same fix to `events$(filter)` (keyed by a stable filter key, or
      disposable)
- [x] Audit `topic$`/`key$` and any other `$` accessors for the same lifecycle wart
      (e.g. `subscribe(topic, cb)` callbacks not removed on `unsubscribe`)
- [x] Add a regression test that calling the accessor N times does not accumulate N
      listeners on the parent stream (and that emissions still reach subscribers)
- [x] Run the SDK verification suite (`npm run check`, `lint`, `format:check`, `test`)

## Resolution

Chose **memoization** (over disposables) so all four `$` accessors share one
identity/lifecycle model.

- `messagesFrom$(peerId)` now caches derived streams in a `peerStreams` map and
  creates exactly one bridge subscription per distinct peer, lazily
  (`messaging.ts`).
- `events$(filter)` caches by a stable, order-independent `filterKey` (fields
  joined with a `\x00` delimiter) in a `filteredStreams` map; one bridge per
  distinct filter (`events.ts`). `events$()` with no filter still returns the
  shared parent stream.
- Regression tests added: `src/messaging.test.ts` (`messagesFrom$` block) and new
  `src/events.test.ts` assert memoized identity, one bridge listener per distinct
  key, no listener accumulation across 50 repeated calls, and correct delivery.

**Audit findings:**

- `topic$` (`topics.ts`) and `key$` (`data.ts`) were already memoized via a
  `Map`, so repeated accessor calls add no listeners — already consistent with
  the fixed accessors. No change needed.
- Separate pre-existing wart, **also fixed in this session**: `Topics.subscribe`
  registered the optional convenience `callback` on the memoized `topic$` stream
  but never removed it, so `unsubscribe(topic)` left it attached. Fixed by tracking
  those teardown handles per topic (`topicCallbacks` map) and detaching them in
  `unsubscribe(topic)` — tying the convenience callback's lifetime to the topic
  subscription. User-owned `topic$(topic).subscribe(...)` handles are left intact
  (caller-managed). Regression tests added in `src/topics.test.ts`.

## Acceptance Criteria

- No derived-stream accessor leaks listeners on the parent stream across repeated calls
- Stream identity/memoization behavior is consistent across `messagesFrom$`,
  `events$`, `topic$`, `key$` (documented if intentionally divergent)
- A test proves listeners do not accumulate; all four SDK checks pass
