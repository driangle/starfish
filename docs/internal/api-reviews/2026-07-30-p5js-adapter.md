# p5.js Adapter — Public API Review

_Task: `01kxnr7sj` · Reviewed: 2026-07-30 · Scope: everything exported from `src/index.ts`_

> **Point-in-time review.** `file:line` references reflect the source as of
> 2026-07-30 and may have since drifted — locate current code by symbol name.

The full public surface (`starfishP5`, `StarfishP5`, `StarfishMedia`, and the
exported types) was inventoried and reviewed against professional API
conventions, p5.js idioms, and consistency with the underlying TypeScript SDK
(`@driangle/starfish-client`). Findings are deduplicated and verified against the
source.

## Summary

- **Total findings: 20** — Critical: 3 · Improvement: 9 · Nit: 8
- Three genuine defects sit inside the everyday creative-coding path: a
  **pool-subscription leak** in `leavePool`, a **trailing-drop throttle** in
  `setPresence` that leaves peers looking frozen, and **`getShared` returning
  `undefined` for data that already exists** because nothing hydrates the cache
  on join.
- The adapter's ergonomic renames (`on`/`emit`/`setShared`) are a reasonable fit
  for p5, but the surface is **inconsistent with itself**: only `on()` is
  lifecycle-safe, callbacks are half unsubscribable, and `payload: any` on the
  hot-path methods disables the type-checking a typed SDK should give.
- An entire feature — **pool matchmaking** (`joinPool`/`leavePool`) — is exported
  but undocumented in the README, and several public signatures reference SDK
  types the adapter never re-exports.

---

## Public export inventory

| Export | Kind | Notes |
| ------ | ---- | ----- |
| `starfishP5(options)` | function (factory) | idiomatic entry point |
| `StarfishP5` | class | also `new`-able |
| `StarfishMedia` | class | reachable via `sf.media`; also exported directly |
| `StarfishP5Options` | type | constructor options |
| `PresenceOptions` | type | `{ throttleMs? }` |
| `PeerPresence` | type | `{ id, name?, presence }` |
| `P5Instance` | type | `{ remove?() }` |
| `PoolOptions` | type | matchmaking config |
| `PoolMatchCallback` | type | match event callback |
| `MediaOptions` | type | WebRTC config |
| `RemoteVideo` | type | draw-ready inbound stream |
| `RemoteVideoFactory` | type | injectable video builder |
| `RemoteVideoHandle` | type | element/video/remove triple |

`StarfishP5` members: `client`, `start()`, `stop()`, `media` (getter),
`connected`, `clientId`, `peers`, `eachPeer()`, `setPresence()`, `on()`,
`emit()`, `setShared()`, `getShared()`, `onShared()`, `joinPool()`,
`leavePool()`, `sendTo()`, `broadcast()`.

`StarfishMedia` members: `start()`, `stop()`, `share()`, `shareCamera()`,
`shareCanvas()`, `subscribeTopic()`, `unsubscribeTopic()`, `remoteVideos()`,
`remoteVideo()`, `eachRemoteVideo()`, `onRemoteVideo()`, `onRemoteVideoEnded()`.

---

## Critical

### C1 — `leavePool` leaks its match subscription and never stops firing

`joinPool` (`starfish-p5.ts:161-174`) subscribes to `pool.matched$` and pushes
the unsubscribe into the shared `subscriptions` array, which is only drained by
`stop()`. `leavePool` (`starfish-p5.ts:176-178`) calls `client.pool.leave(pool)`
and nothing else — it never removes that subscription. So after `leavePool`, the
`onMatch` callback stays live and will fire on the next match event; and calling
`joinPool` twice for the same pool issues a second `pool.enter` **and** stacks a
second subscription, so a later match invokes `onMatch` twice. There is also no
per-pool bookkeeping, so `leavePool("a")` cannot know which subscription to drop
even if it tried. **Fix:** track subscriptions per pool (a `Map<string,
Unsubscribe>`) and tear the matching one down in `leavePool`; guard against
double-entry.

### C2 — `setPresence` throttling drops the trailing update, so peers freeze mid-gesture

`setPresence` (`starfish-p5.ts:114-119`) is leading-edge only: the first call in
a window is sent, every subsequent call within `throttleMs` is silently dropped
with no trailing flush. In the canonical usage — `setPresence({x: mouseX, y:
mouseY})` every `draw()` — the **final** position a peer settles on almost always
lands inside a throttle window and is never transmitted, so remote cursors stop a
few pixels short of where the peer actually is and stay there until the next
movement. This is a visible correctness bug in the adapter's headline feature.
**Fix:** schedule a trailing send (store the last dropped value and flush it when
the window elapses), or document the drop loudly — but for presence a
trailing-edge flush is the expected behavior.

### C3 — `getShared` returns `undefined` for keys that already exist

The shared-data cache (`sharedCache`) is populated **only** by future
`changed$` session events (`starfish-p5.ts:59-65`); nothing reads current state
on join. A peer joining a session where `"bg"` was set before it arrived gets
`getShared("bg") === undefined` until some peer writes it again — even though the
value exists server-side and the SDK exposes `client.get({key, scope:
"session"})`. The README presents `getShared` as a plain "read from cache" with no
hint that the cache starts empty. **Fix:** hydrate known keys on `start()` (or
lazily fetch on first `getShared`/`onShared` for a key via `client.get`), or
document that `getShared` only reflects changes observed since join.

---

## Improvement

### I1 — Hot-path payloads are typed `any`, defeating user type-checking

`on(topic, cb: (payload: any, …))`, `emit(topic, payload: any)`,
`sendTo(peerId, payload: any)`, and `broadcast(payload: any)`
(`starfish-p5.ts:121/140/180/184`) all use `any`. A payload containing
`undefined`, a function, or a `Map` type-checks fine and then fails or silently
corrupts at the wire boundary. For a TypeScript-authored SDK this throws away the
main benefit. **Fix:** use `unknown` (or a shared JSON-serializable type) for
inputs, and consider a payload generic on `on`. Mirrors the SDK's own M3.

### I2 — `RemoteVideo.element`/`.video` (and the handle) are typed `unknown`

`RemoteVideo.element`, `RemoteVideo.video` (`types.ts:44-46`) and the matching
`RemoteVideoHandle` fields (`media-video.ts:11-13`) are `unknown`, so the
documented `image(rv.element, …)` only compiles because p5's `image()` is itself
loosely typed — users get zero editor help and must cast to do anything else with
the node. The JSDoc promises a `p5.MediaElement`/`<video>` but the type says
nothing. **Fix:** model these as a small documented union
(`p5.MediaElement | HTMLVideoElement` / `HTMLVideoElement`), or a named interface,
so the contract is expressed in the type, not just prose.

### I3 — `on()`/`onShared()` return `void`; media callbacks return `Unsubscribe`

`onRemoteVideo`/`onRemoteVideoEnded` (`media.ts:129-139`) hand back an
`Unsubscribe`, but `on` (`starfish-p5.ts:121`) and `onShared`
(`starfish-p5.ts:152`) return nothing — the only way to detach either is the
all-or-nothing `stop()`. Beyond the asymmetry, this is a latent leak: each `on`
call pushes another subscription (and re-subscribes at the SDK level, so
subscribing the same topic twice double-delivers), with no way to undo a single
one. **Fix:** return an `Unsubscribe` from `on`/`onShared` for parity with the
media callbacks, and de-dupe repeat topic subscriptions.

### I4 — Only `on()` is lifecycle-safe; every other verb hits a possibly-disconnected client

`on` queues subscriptions until `start()` (`starfish-p5.ts:122-126`), but `emit`,
`setShared`, `setPresence`, `sendTo`, `broadcast`, and `joinPool` all call
straight through to the client with no guard. Calling any of them before `start()`
(easy to do in `setup()`) reaches the client while disconnected, with behavior
that differs from the one method that was made defensive. **Fix:** pick one model
— queue all pre-`start()` calls, or document clearly that only subscriptions are
buffered and the rest require a connected client.

### I5 — Pool matchmaking is a fully public feature with no README coverage

`joinPool`, `leavePool`, `PoolOptions`, and `PoolMatchCallback` are exported and
non-trivial (group size, five `mode`s, attributes, filter), yet the README has no
pool section, example, or mention. A first-class capability is effectively
undiscoverable. **Fix:** add a "Matchmaking / Pools" section with a runnable
example and document `PoolOptions` fields and each `mode`.

### I6 — Public method signatures reference SDK types the adapter never re-exports

`StarfishMedia.share(stream: MediaStreamLike, opts?: ShareOptions): Publication`
(`media.ts:79`) and `shareCamera`/`shareCanvas` expose `ShareOptions`,
`Publication`, and `MediaStreamLike` in their signatures, but `index.ts` doesn't
re-export them. A TypeScript consumer who wants to name the options or the return
value must add a direct dependency on `@driangle/starfish-client` and import from
it — the adapter's public API isn't self-contained. **Fix:** re-export the SDK
types that appear in the adapter's own public signatures.

### I7 — `StarfishMedia.start()`/`stop()` are public but are internal lifecycle hooks

`start()`/`stop()` (`media.ts:58/69`) exist to be driven by `StarfishP5.start()`/
`stop()`. Exposing them invites callers to `sf.media.stop()` mid-session,
desyncing the media plane from the client that still thinks it's live. **Fix:**
make them internal (package-private convention, or move the wiring so the class
doesn't need public start/stop), keeping the shared-media verbs as the surface.

### I8 — The `media` getter throws when media is disabled

`get media()` (`starfish-p5.ts:91-94`) throws unless `media` was enabled. A getter
that throws is surprising — logging `sf`, destructuring, or a defensive
`sf.media?.…` all blow up rather than yielding a falsy value, and the `StarfishMedia`
return type gives no hint it can fail. (Same critique the SDK review raised as
M1.) **Fix:** return `StarfishMedia | null` and let callers null-check, or expose
a `hasMedia` boolean alongside.

### I9 — `joinPool` takes a required positional options object

`joinPool(pool, options, onMatch)` (`starfish-p5.ts:161`) makes `options`
mandatory even though every field is optional, forcing `joinPool("lobby", {},
cb)`. Three positional parameters — two of them a config object and a callback —
also sits at the edge of the project's "use an options object past 3 params"
convention. **Fix:** default `options` to `{}` (`options: PoolOptions = {}`), or
fold it into a single `{ pool, onMatch, ...opts }` object.

---

## Nit

- **N1** `leavePool` is `async`/`Promise<void>` but does no async work —
  `client.pool.leave` returns `void` synchronously (`starfish-p5.ts:176`). The
  signature implies an awaitable teardown that doesn't exist; make it `void` (or
  make it genuinely await, tied to C1).
- **N2** `MediaOptions.iceServers?: unknown[]` (`types.ts:23`) and
  `PoolOptions.filter?: Record<string, string>` (`types.ts:76`) are weakly typed
  and — for `filter` — undocumented; a reader can't tell how `filter` relates to
  `attributes`. Introduce a real `IceServer` type and document `filter`.
- **N3** `P5Instance` only declares `remove?()` (`types.ts:7-9`), but the media
  code reads `p5.canvas` and `p5.constructor` (`media.ts:176`,
  `media-video.ts:63`). The public type under-describes what the adapter relies
  on, so a typed p5 instance gives no compile guarantee. Model the members
  actually used.
- **N4** No error/disconnect surface: `connected` is poll-only and there is no
  `onError`/`onDisconnect`/`onReconnect`, even though the SDK exposes
  `connection$`. Polling in `draw()` is idiomatic for p5, but a rejected
  reconnect is invisible. Consider a minimal connection-state callback.
- **N5** `on`/`emit` are ergonomic renames of the SDK's `subscribe`/`publish`,
  but `emit` also collides semantically with p5-adjacent EventEmitter grammar,
  and `sf.on(topic, cb)` means something different from `sf.client.on(cb)` (the
  SDK's `on` fires on **every** frame). Since `client` is public, document the
  mapping so users bridging to the raw client aren't surprised.
- **N6** `peers` getter returns the live internal `_peers` array
  (`starfish-p5.ts:104-106`), not a copy — a caller can mutate adapter state.
  `remoteVideos()` correctly returns a fresh array; align the two.
- **N7** `setShared` always uses `op: "replace"` (`starfish-p5.ts:144-146`). A
  fine simplification for the p5 audience, but document that shared writes are
  whole-value replacements (no partial/merge/add ops surfaced).
- **N8** `RemoteVideo` exposes both `element` (p5.MediaElement) and `video` (raw
  `<video>`) (`types.ts:43-46`); document when to reach for which, since both are
  `unknown` and the distinction isn't self-evident.

---

## Recommended sequencing

1. **Fix the three defects first** (C1 pool leak, C2 presence trailing-drop, C3
   shared-data hydration) — each breaks expected behavior in the everyday path.
2. **Tighten the type contract** (I1 `any` → `unknown`, I2 typed video handles,
   I6 re-export SDK types) so the adapter delivers the safety a typed SDK should.
3. **Make the surface consistent** (I3 return `Unsubscribe`, I4 uniform
   pre-connect handling, I7 hide media lifecycle, I8 non-throwing `media`).
4. **Close the docs gap** (I5 pools) and batch the nits into the passes that
   already touch those files. Breaking changes are acceptable pre-release, so
   prefer the correct shape over compatibility.
