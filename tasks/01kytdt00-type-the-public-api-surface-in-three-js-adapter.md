---
id: "01kytdt00"
title: "Type the public API surface in Three.js adapter"
status: completed
priority: medium
dependencies: ["01kxnr7th"]
tags: ["threejs", "adapter", "api", "threejs-api-review"]
touches: ["adapters"]
created_at: 2026-07-30
completed_at: 2026-07-31
---

# Type the public API surface in Three.js adapter

## Objective

Tighten the type contract of the Three.js adapter so it delivers the safety a
typed SDK should. Resolves the typing findings from the API review
(`docs/internal/api-reviews/2026-07-30-threejs-adapter.md`): **I1, I2, I6, N2, N11**.

## Tasks

- [x] **I1** Replace `payload: any` on the hot-path methods with `unknown` (or a
      shared JSON-serializable type): `on` callback payload, `emit`, `stream`,
      `sendTo`, `broadcast` (`starfish-three.ts:124/143/147/193/197`). Consider a
      payload generic on `on`
- [x] **I2** Type the remote-texture fields instead of `unknown`:
      `RemoteTexture.texture` / `.video` (`types.ts:52-55`) and
      `RemoteTextureHandle.texture` / `.video` (`media-texture.ts:19-22`). Parameterize
      on a `ThreeLike`-derived texture type (so `texture` reads as a `VideoTexture`)
      and type `video` as `HTMLVideoElement`, preserving the `three`-decoupling design
- [x] **I6** Re-export the SDK types that appear in the adapter's own public
      signatures (`ShareOptions`, `Publication`, `MediaStreamLike` used by
      `StarfishMedia.share`/`shareCamera`/`shareCanvas`) from `index.ts`, so consumers
      don't need a direct `@driangle/starfish-client` import to name them
- [x] **N2** Strengthen weakly-typed options: introduce a real `IceServer` type for
      `MediaOptions.iceServers` (`types.ts:32`, currently `unknown[]`) and clarify
      `PoolOptions.filter` typing/semantics vs `attributes` (`types.ts:72`)
- [x] **N11** Import and reference the SDK's `PoolMode` for `PoolOptions.mode`
      (`types.ts:70`) instead of re-declaring the `"auto" | "claim" | "mutual" |
      "propose" | "delegated"` union inline, so the adapter can't silently drift when
      the SDK adds a mode
- [x] Run the adapter verification suite from `adapters/threejs/`
      (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- No `any` in the public payload signatures; inputs are `unknown` or a typed
  JSON-serializable shape
- Remote-texture `texture`/`video` are expressed as types, not `unknown`
- SDK types used in the adapter's public signatures are re-exported from `index.ts`
- `iceServers` has a real type; `filter` typing/semantics are clear; `PoolOptions.mode`
  references the SDK `PoolMode`
- All four adapter checks pass
