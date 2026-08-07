---
id: "01kytdstr"
title: "Fix correctness defects in Three.js adapter"
status: completed
priority: high
dependencies: ["01kxnr7th"]
tags: ["threejs", "adapter", "api", "threejs-api-review"]
touches: ["adapters"]
created_at: 2026-07-30
completed_at: 2026-07-31
---

# Fix correctness defects in Three.js adapter

## Objective

Fix the three critical findings from the Three.js adapter API review
(`docs/internal/api-reviews/2026-07-30-threejs-adapter.md`): **C1, C2, C3**. Each breaks
expected behavior in the everyday render-loop path.

These three defects are **shared with the p5.js adapter** — `StarfishThree` and
`StarfishP5` wrap the same `StarfishClient` core. The equivalent p5.js fixes
landed in `01kyst6x5`; reuse that approach and, where practical, extract the
shared logic (presence throttle, pool-subscription bookkeeping, shared-data
hydration) so both adapters share one correct implementation instead of two.

## Tasks

- [x] **C1** Stop `leavePool` from leaking its match subscription
      (`starfish-three.ts:174-191`): `joinPool` subscribes to `pool.matched$` and only
      `stop()` ever drains it, so after `leavePool` the `onMatch` callback keeps
      firing, and a second `joinPool` for the same pool issues a duplicate
      `pool.enter` (always with `create: true`) and stacks a second subscription. Track
      subscriptions per pool (e.g. `Map<string, Unsubscribe>`), tear the matching one
      down in `leavePool`, and guard against double-entry
- [x] **C2** Fix `setPresence` trailing-drop throttle (`starfish-three.ts:117-122`):
      the leading-edge-only `Date.now()` throttle drops the final update in a window,
      so remote avatars settle short of the peer's real position and stay there. Add a
      trailing-edge flush (store the last dropped value and send it when the window
      elapses)
- [x] **C3** Hydrate shared data on join (`starfish-three.ts:62-68`, `getShared`): the
      cache is populated only by future `changed$` events, so `getShared` returns
      `undefined` for keys set before this peer joined. Hydrate known keys on
      `start()` (or lazily fetch on first `getShared`/`onShared` via
      `client.get({ key, scope: "session" })`), and reconcile `getShared`
      (cache-backed) with `onShared` (`key$`-backed) so they agree for the same key
- [x] Add/extend unit tests covering: no stale `onMatch` after `leavePool`, no
      duplicate enter on re-`joinPool`, trailing presence flush, and `getShared`
      returning pre-existing values after join
- [x] Run the adapter verification suite from `adapters/threejs/`
      (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- `leavePool` detaches its own match subscription; re-`joinPool` does not duplicate
  enters or callbacks
- The final `setPresence` value in a throttle window is delivered (trailing flush)
- `getShared`/`onShared` reflect shared data that existed before the client joined
  and agree for the same key
- New regression tests cover all three defects
- All four adapter checks pass
