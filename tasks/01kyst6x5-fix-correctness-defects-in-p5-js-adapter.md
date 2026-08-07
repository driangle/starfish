---
id: "01kyst6x5"
title: "Fix correctness defects in p5.js adapter"
status: completed
priority: high
dependencies: ["01kxnr7sj"]
tags: ["p5js", "adapter", "api", "p5-api-review"]
touches: ["adapters"]
created_at: 2026-07-30
completed_at: 2026-07-30
---

# Fix correctness defects in p5.js adapter

## Objective

Fix the three critical findings from the p5.js adapter API review
(`docs/internal/api-reviews/2026-07-30-p5js-adapter.md`): **C1, C2, C3**. Each breaks
expected behavior in the everyday creative-coding path.

## Tasks

- [x] **C1** Stop `leavePool` from leaking its match subscription
      (`starfish-p5.ts:161-178`): `joinPool` subscribes to `pool.matched$` and only
      `stop()` ever drains it, so after `leavePool` the `onMatch` callback keeps
      firing, and a second `joinPool` for the same pool issues a duplicate
      `pool.enter` and stacks a second subscription. Track subscriptions per pool
      (e.g. `Map<string, Unsubscribe>`), tear the matching one down in `leavePool`,
      and guard against double-entry
- [x] **C2** Fix `setPresence` trailing-drop throttle (`starfish-p5.ts:114-119`):
      the leading-edge-only throttle drops the final update in a window, so remote
      cursors settle a few pixels short of the peer's real position and stay there.
      Add a trailing-edge flush (store the last dropped value and send it when the
      window elapses)
- [x] **C3** Hydrate shared data on join (`starfish-p5.ts:59-65`, `getShared`): the
      cache is populated only by future `changed$` events, so `getShared` returns
      `undefined` for keys set before this peer joined. Hydrate known keys on
      `start()` (or lazily fetch on first `getShared`/`onShared` via
      `client.get({ key, scope: "session" })`)
- [x] Add/extend unit tests covering: no stale `onMatch` after `leavePool`, no
      duplicate enter on re-`joinPool`, trailing presence flush, and `getShared`
      returning pre-existing values after join
- [x] Run the adapter verification suite from `adapters/p5js/`
      (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- `leavePool` detaches its own match subscription; re-`joinPool` does not duplicate
  enters or callbacks
- The final `setPresence` value in a throttle window is delivered (trailing flush)
- `getShared`/`onShared` reflect shared data that existed before the client joined
- New regression tests cover all three defects
- All four adapter checks pass
