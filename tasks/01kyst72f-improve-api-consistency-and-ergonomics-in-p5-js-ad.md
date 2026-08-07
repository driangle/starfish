---
id: "01kyst72f"
phase: mvp
title: "Improve API consistency and ergonomics in p5.js adapter"
status: completed
priority: medium
dependencies: ["01kxnr7sj"]
tags: ["p5js", "adapter", "api", "p5-api-review"]
touches: ["adapters", "docs"]
created_at: 2026-07-30
completed_at: 2026-08-05
---

# Improve API consistency and ergonomics in p5.js adapter

## Objective

Make the p5.js adapter surface consistent with itself and predictable to use.
Resolves the ergonomics findings from the API review
(`docs/internal/api-reviews/2026-07-30-p5js-adapter.md`): **I3, I4, I7, I8, I9, N6**.

## Tasks

- [x] **I3** Return an `Unsubscribe` from `on` and `onShared`
      (`starfish-p5.ts:121/152`) for parity with the media callbacks
      (`onRemoteVideo`/`onRemoteVideoEnded`), and de-dupe repeat subscriptions to the
      same topic so a topic isn't double-delivered
- [x] **I4** Make pre-`start()` behavior uniform: today only `on` queues until
      connect while `emit`, `setShared`, `setPresence`, `sendTo`, `broadcast`,
      `joinPool` hit the client immediately. Either buffer all pre-`start()` calls or
      document clearly that only subscriptions are queued
- [x] **I7** Stop exposing `StarfishMedia.start()`/`stop()` (`media.ts:58/69`) as
      public — they are internal lifecycle hooks driven by `StarfishP5.start()`/
      `stop()`; making them public invites desyncing the media plane from the client
- [x] **I8** Make the `media` getter non-throwing (`starfish-p5.ts:91-94`): return
      `StarfishMedia | null` (and/or add a `hasMedia` boolean) instead of throwing when
      media is disabled, so logging/destructuring/`?.` don't blow up
- [x] **I9** Default `joinPool`'s options so it isn't a required positional
      (`starfish-p5.ts:161`): `options: PoolOptions = {}`, or fold into a single
      `{ pool, onMatch, ...opts }` object
- [x] **N6** Return a copy from the `peers` getter (`starfish-p5.ts:104-106`) instead
      of the live internal `_peers` array, matching `remoteVideos()`
- [x] Update `index.ts` exports, README snippets, and examples affected by these
      changes
- [x] Run the adapter verification suite from `adapters/p5js/`
      (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- `on`/`onShared` return `Unsubscribe`; duplicate topic subscriptions are de-duped
- One documented model for pre-`start()` calls
- Media lifecycle methods are no longer public; shared-media verbs remain the surface
- `media` no longer throws when disabled; callers can null-check
- `joinPool` options are optional; `peers` returns a copy
- All four adapter checks pass
