---
id: "01kyst6x6"
phase: mvp
title: "Type the public API surface in p5.js adapter"
status: completed
priority: medium
dependencies: ["01kxnr7sj"]
tags: ["p5js", "adapter", "api", "p5-api-review"]
touches: ["adapters"]
created_at: 2026-07-30
completed_at: 2026-08-05
---

# Type the public API surface in p5.js adapter

## Objective

Tighten the type contract of the p5.js adapter so it delivers the safety a
typed SDK should. Resolves the typing findings from the API review
(`docs/internal/api-reviews/2026-07-30-p5js-adapter.md`): **I1, I2, I6, N2, N3**.

## Tasks

- [x] **I1** Replace `payload: any` on the hot-path methods with `unknown` (or a
      shared JSON-serializable type): `on` callback payload, `emit`, `sendTo`,
      `broadcast` (`starfish-p5.ts:121/140/180/184`). Consider a payload generic on
      `on`
- [x] **I2** Type the remote-video handles instead of `unknown`: `RemoteVideo.element`
      / `.video` (`types.ts:44-46`) and `RemoteVideoHandle.element` / `.video`
      (`media-video.ts:11-13`). Model as a documented union
      (`p5.MediaElement | HTMLVideoElement` / `HTMLVideoElement`) or a named interface
- [x] **I6** Re-export the SDK types that appear in the adapter's own public
      signatures (`ShareOptions`, `Publication`, `MediaStreamLike` used by
      `StarfishMedia.share`/`shareCamera`/`shareCanvas`) from `index.ts`, so consumers
      don't need a direct `@driangle/starfish-client` import to name them
- [x] **N2** Strengthen weakly-typed options: introduce a real `IceServer` type for
      `MediaOptions.iceServers` (`types.ts:23`, currently `unknown[]`) and clarify
      `PoolOptions.filter` typing/semantics vs `attributes` (`types.ts:76`)
- [x] **N3** Make `P5Instance` describe the members the adapter actually uses —
      `canvas` and `constructor` are read in `media.ts:176` / `media-video.ts:63` but
      the type only declares `remove?()` (`types.ts:7-9`)
- [x] Run the adapter verification suite from `adapters/p5js/`
      (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- No `any` in the public payload signatures; inputs are `unknown` or a typed
  JSON-serializable shape
- Remote-video element/video are expressed as types, not `unknown`
- SDK types used in the adapter's public signatures are re-exported from `index.ts`
- `iceServers` has a real type; `filter` typing/semantics are clear; `P5Instance`
  models the members the adapter relies on
- All four adapter checks pass
