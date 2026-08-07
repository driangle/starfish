---
id: "01kyst6x7"
phase: mvp
title: "Document pools and naming polish in p5.js adapter"
status: completed
priority: low
dependencies: ["01kxnr7sj"]
tags: ["p5js", "adapter", "api", "p5-api-review", "docs"]
touches: ["adapters", "docs"]
created_at: 2026-07-30
completed_at: 2026-08-07
---

# Document pools and naming polish in p5.js adapter

## Objective

Close the documentation gap and land the low-severity polish from the p5.js
adapter API review (`docs/internal/api-reviews/2026-07-30-p5js-adapter.md`): **I5, N1, N4,
N5, N7, N8**.

## Tasks

- [x] **I5** Document pool matchmaking in the README: `joinPool`/`leavePool` are
      exported and non-trivial (group size, five `mode`s, attributes, filter) but have
      no section, example, or field reference. Add a "Matchmaking / Pools" section with
      a runnable example and document `PoolOptions` and each `mode`
- [x] **N1** Make `leavePool` synchronous (`starfish-p5.ts:176`): it is `async`/
      `Promise<void>` but `client.pool.leave` returns `void` with no async work, so the
      awaitable signature is misleading (coordinate with the C1 fix)
- [x] **N4** Document when to use `RemoteVideo.element` (p5.MediaElement) vs `.video`
      (raw `<video>`) (`types.ts:43-46`)
- [x] **N5** Document the naming map from the adapter's ergonomic verbs to the SDK
      (`on`→`subscribe`/`topic$`, `emit`→`publish`, `setShared`/`getShared`→`save`/
      `get`, `sendTo`→`send`), and note that `sf.on(topic, cb)` differs from
      `sf.client.on(cb)` (which fires on every frame) so users bridging to the raw
      client aren't surprised
- [x] **N7** Document that `setShared` writes are whole-value replacements
      (`op: "replace"`, `starfish-p5.ts:144-146`) — no partial/merge/add ops surfaced
- [x] **N8** (folds into N4) ensure the `RemoteVideo` shape is fully documented once
      the element/video types land
- [x] Run the adapter verification suite from `adapters/p5js/`
      (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- README documents pool matchmaking with an example and `PoolOptions`/`mode`
  reference
- `leavePool` signature matches its (synchronous) behavior
- README documents `element` vs `video`, the adapter→SDK naming map and the `on`
  collision, and the replace-only nature of `setShared`
- All four adapter checks pass
