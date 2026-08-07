---
id: "01kytdt10"
title: "Document pools, JSDoc, and naming polish in Three.js adapter"
status: completed
priority: low
dependencies: ["01kxnr7th"]
tags: ["threejs", "adapter", "api", "threejs-api-review", "docs"]
touches: ["adapters"]
created_at: 2026-07-30
completed_at: 2026-07-31
---

# Document pools, JSDoc, and naming polish in Three.js adapter

## Objective

Close the documentation gap and land the low-severity polish from the Three.js
adapter API review (`docs/internal/api-reviews/2026-07-30-threejs-adapter.md`): **I5, I12,
N1, N3, N4, N6, N7, N8, N9**.

## Tasks

- [x] **I5** Document pool matchmaking in the README: `joinPool`/`leavePool` are
      exported and non-trivial (group size, five `mode`s, attributes, filter) but the
      README's API list stops at `sendTo`/`broadcast` with no pool section. Add a
      "Matchmaking / Pools" section with a runnable example and document `PoolOptions`
      and each `mode`
- [x] **I12** Add one-line JSDoc to the undocumented core `StarfishThree` methods and
      getters (`start`, `stop`, `setPresence`, `on`, `emit`, `stream`, `setShared`,
      `getShared`, `onShared`, `joinPool`, `leavePool`, `sendTo`, `broadcast`,
      `eachPeer`, `peers`, `connected`, `clientId`) and to the `StarfishThreeOptions`
      fields, `Peer`, `PeerCallbacks`, `PresenceOptions`, `PoolOptions`, and
      `PoolMatchCallback` types — the media plane is richly documented but the everyday
      surface shows nothing on IDE hover. Lift wording from the README
- [x] **N1** Make `leavePool` synchronous (`starfish-three.ts:189`): it is `async`/
      `Promise<void>` but `client.pool.leave` returns `void` with no async work, so the
      awaitable signature is misleading (coordinate with the C1 fix in `01kytdstr`)
- [x] **N3** Add a minimal connection-state surface: `connected` is poll-only and
      there is no `onError`/`onDisconnect`/`onReconnect`, though the SDK exposes
      `connection$`, so a rejected reconnect is invisible to a scene. Add a small
      connection-state callback (or document the polling model explicitly)
- [x] **N4** Document the naming map from the adapter's ergonomic verbs to the SDK
      (`on`→`subscribe`/`topic$`, `emit`→`publish`, `stream`→unreliable `publish`,
      `setShared`/`getShared`→`save`/`get`, `sendTo`→`send`), and note that
      `sf.on(topic, cb)` differs from `sf.client.on(cb)` (which fires on every frame)
      so users bridging to the raw client aren't surprised
- [x] **N6** Document that `setShared` writes are whole-value replacements
      (`op: "replace"`, `starfish-three.ts:157-159`) — no partial/merge/add ops surfaced
- [x] **N7** Document when to use `RemoteTexture.texture` (the `VideoTexture` for
      `material.map`) vs `.video` (raw `<video>`) (`types.ts:52-55`)
- [x] **N8** Align cleanup naming with Three.js: `RemoteTextureHandle.remove()`
      (`media-texture.ts:23,65`) releases GPU resources, where Three's idiom is
      `.dispose()`. Rename (or alias) so a Three developer finds the expected verb
- [x] **N9** Reconsider the `stream(topic, payload)` name (`starfish-three.ts:147`):
      it overloads "stream" against the media plane's `MediaStream`/`RemoteStream`/
      `shareCamera`. Rename to something that doesn't collide with media (e.g. an
      `emit`-with-unreliable-delivery variant), or document the distinction clearly
- [x] Run the adapter verification suite from `adapters/threejs/`
      (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- README documents pool matchmaking with an example and `PoolOptions`/`mode`
  reference
- Core `StarfishThree` methods and option types carry JSDoc
- `leavePool` signature matches its (synchronous) behavior; a connection-state
  surface exists or the polling model is documented
- README documents the adapter→SDK naming map and the `on` collision, the
  replace-only nature of `setShared`, and `texture` vs `video`
- Cleanup naming and the `stream()` name are resolved for Three.js idiom fit
- All four adapter checks pass
