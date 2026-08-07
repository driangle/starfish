---
id: "01kytdsts"
title: "Improve API consistency and ergonomics in Three.js adapter"
status: completed
priority: medium
dependencies: ["01kxnr7th"]
tags: ["threejs", "adapter", "api", "threejs-api-review"]
touches: ["adapters", "docs"]
created_at: 2026-07-30
completed_at: 2026-07-31
---

# Improve API consistency and ergonomics in Three.js adapter

## Objective

Make the Three.js adapter surface consistent with itself, with the p5.js
adapter, and predictable to use. Resolves the ergonomics and surface-area
findings from the API review (`docs/internal/api-reviews/2026-07-30-threejs-adapter.md`):
**I3, I4, I7, I8, I9, I10, I11, N5, N10**.

## Tasks

- [x] **I3** Return an `Unsubscribe` from `on` and `onShared`
      (`starfish-three.ts:124/165`) for parity with the media callbacks
      (`onRemoteTexture`/`onRemoteTextureEnded`), and de-dupe repeat subscriptions to
      the same topic so a topic isn't double-delivered
- [x] **I4** Make pre-`start()` behavior uniform: today only `on` queues until
      connect while `emit`, `stream`, `setShared`, `setPresence`, `sendTo`,
      `broadcast`, `joinPool` hit the client immediately. Either buffer all
      pre-`start()` calls or document clearly that only subscriptions are queued
- [x] **I7** Stop exposing `StarfishMedia.start()`/`stop()` (`media.ts:65/76`) as
      public — they are internal lifecycle hooks driven by `StarfishThree.start()`/
      `stop()`; making them public invites desyncing the media plane from the client
- [x] **I8** Make the `media` getter non-throwing (`starfish-three.ts:93-97`): return
      `StarfishMedia | null` (and/or add a `hasMedia` boolean) instead of throwing when
      media is disabled, so logging/destructuring/`?.` don't blow up
- [x] **I9** Default `joinPool`'s options so it isn't a required positional
      (`starfish-three.ts:174`): `options: PoolOptions = {}`, or fold into a single
      `{ pool, onMatch, ...opts }` object
- [x] **I10** Resolve `PeerManager`'s over-exposure (`index.ts:3`, README:44): its
      only method is `update(presenceMap: Map<string, any>, selfId)` — a raw SDK-shaped
      input a "standalone" consumer can't produce. Either keep the tracker internal for
      parity with p5.js (which uses a private `toPeers`), or, if it stays public, give
      `update` a typed presence-entry input and document the standalone flow
- [x] **I11** Align the media helpers with p5.js: keep `applyVideoTexture` internal
      (callers use the typed `StarfishMedia.applyToMaterial`) rather than exporting the
      untyped `applyVideoTexture(material: unknown, texture: unknown)`
      (`media-texture.ts:80`); if `videoTextureFactory` stays public as an injection
      seam, document it as such and tighten its signature
- [x] **N5** Return a copy from the `peers` getter (`starfish-three.ts:107-109`)
      instead of the live internal `_peers` array, matching `remoteTextures()`
- [x] **N10** Add a double-call guard to `StarfishThree.start()`
      (`starfish-three.ts:71`) matching `StarfishMedia.start()`'s `started` flag, so a
      second `start()` doesn't re-connect and re-join
- [x] Update `index.ts` exports, README snippets, and examples affected by these
      changes
- [x] Run the adapter verification suite from `adapters/threejs/`
      (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- `on`/`onShared` return `Unsubscribe`; duplicate topic subscriptions are de-duped
- One documented model for pre-`start()` calls
- Media lifecycle methods are no longer public; shared-media verbs remain the surface
- `media` no longer throws when disabled; callers can null-check
- `joinPool` options are optional; `peers` returns a copy; `start()` is idempotent
- `PeerManager` and `applyVideoTexture` exposure is resolved consistently with p5.js
- All four adapter checks pass
