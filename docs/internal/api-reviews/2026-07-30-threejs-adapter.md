# Three.js Adapter — Public API Review

_Task: `01kxnr7th` · Reviewed: 2026-07-30 · Scope: everything exported from `src/index.ts`_

> **Point-in-time review.** `file:line` references reflect the source as of
> 2026-07-30 and may have since drifted — locate current code by symbol name.

The full public surface (`starfishThree`, `StarfishThree`, `PeerManager`,
`StarfishMedia`, the `videoTextureFactory`/`applyVideoTexture` helpers, and the
exported types) was inventoried and reviewed against professional API
conventions, Three.js idioms, and consistency with the underlying TypeScript SDK
(`@driangle/starfish-client`) and the sibling p5.js adapter. Findings are
deduplicated and verified against the source.

## Summary

- **Total findings: 26** — Critical: 3 · Improvement: 12 · Nit: 11
- The Three.js adapter shares its core (`StarfishThree`) with the p5.js adapter,
  and inherits the **same three defects** on the everyday path: a
  **pool-subscription leak** in `leavePool`, a **trailing-drop throttle** in
  `setPresence` that leaves peers looking frozen, and **`getShared` returning
  `undefined` for data that already exists** because nothing hydrates the cache
  on join.
- The Three.js surface is **larger than p5's for the same job** — it exports
  `PeerManager`, `PeerCallbacks`, and two free functions
  (`videoTextureFactory`/`applyVideoTexture`) that p5 keeps internal — and much
  of that extra surface is typed `unknown`/`Map<string, any>`, so the adapter
  hands out API without a contract.
- Three.js integration itself is idiomatic where it counts (`material.map` +
  `needsUpdate`, a minimal `ThreeLike` seam, per-stream `VideoTexture` disposal),
  but the cleanup verb (`remove()` vs Three's `dispose()`) and the overloaded
  `stream()` name cut against Three conventions.
- **Documentation is lopsided**: the media plane and the texture helpers are
  thoroughly JSDoc'd, while the core `StarfishThree` methods and most option
  types carry none — and an entire feature, **pool matchmaking**, is exported but
  absent from the README.

---

## Public export inventory

| Export | Kind | Notes |
| ------ | ---- | ----- |
| `starfishThree(options)` | function (factory) | idiomatic entry point |
| `StarfishThree` | class | also `new`-able |
| `PeerManager` | class | standalone peer tracker; **exported (p5 keeps this internal)** |
| `StarfishMedia` | class | reachable via `sf.media`; also exported directly |
| `videoTextureFactory(three?)` | function | injectable texture builder |
| `applyVideoTexture(material, texture)` | function | one-liner `map`+`needsUpdate` setter |
| `StarfishThreeOptions` | type | constructor options |
| `Peer` | type | `{ id, name?, presence }` (p5 calls this `PeerPresence`) |
| `PeerCallbacks` | type | `onJoin`/`onUpdate`/`onLeave` |
| `PresenceOptions` | type | `{ throttleMs? }` |
| `PoolOptions` | type | matchmaking config |
| `PoolMatchCallback` | type | match event callback |
| `MediaOptions` | type | WebRTC config |
| `RemoteTexture` | type | `VideoTexture`-wrapped inbound stream |
| `ThreeLike` | type | the `{ VideoTexture }` seam |
| `RemoteTextureFactory` | type | injectable texture builder |
| `RemoteTextureHandle` | type | texture/video/remove triple |

`StarfishThree` members: `client`, `start()`, `stop()`, `media` (getter),
`connected`, `clientId`, `peers`, `eachPeer()`, `setPresence()`, `on()`,
`emit()`, `stream()`, `setShared()`, `getShared()`, `onShared()`, `joinPool()`,
`leavePool()`, `sendTo()`, `broadcast()`.

`StarfishMedia` members: `start()`, `stop()`, `share()`, `shareCamera()`,
`shareCanvas()`, `subscribeTopic()`, `unsubscribeTopic()`, `remoteTextures()`,
`remoteTexture()`, `eachRemoteTexture()`, `onRemoteTexture()`,
`onRemoteTextureEnded()`, `applyToMaterial()`.

`PeerManager` members: `update(presenceMap, selfId)`, `dispose()`.

---

## Critical

### C1 — `leavePool` leaks its match subscription and never stops firing

`joinPool` (`starfish-three.ts:174-187`) subscribes to `pool.matched$` and pushes
the unsubscribe into the shared `subscriptions` array, which is only drained by
`stop()`. `leavePool` (`starfish-three.ts:189-191`) calls
`client.pool.leave(pool)` and nothing else — it never removes that subscription.
So after `leavePool`, the `onMatch` callback stays live and fires on the next
match event; and calling `joinPool` twice for the same pool issues a second
`pool.enter` (always with `create: true`) **and** stacks a second subscription,
so a later match invokes `onMatch` twice. There is no per-pool bookkeeping, so
`leavePool("a")` cannot know which subscription to drop even if it tried.
**Fix:** track subscriptions per pool (a `Map<string, Unsubscribe>`) and tear the
matching one down in `leavePool`; guard against double-entry.

### C2 — `setPresence` throttling drops the trailing update, so peers freeze mid-gesture

`setPresence` (`starfish-three.ts:117-122`) is leading-edge only: the first call
in a window is sent, every subsequent call within `throttleMs` is silently
dropped via a `Date.now()` compare with no trailing flush. In the canonical
render-loop usage — `sf.setPresence({ pos: [...camera.position] })` every frame —
the **final** position a peer settles on almost always lands inside a throttle
window and is never transmitted, so remote avatars stop short of where the peer
actually is and stay there until the next movement. This is a visible
correctness bug in the adapter's headline feature. **Fix:** schedule a trailing
send (store the last dropped value and flush it when the window elapses); for
presence, trailing-edge is the expected behavior. (The p5.js adapter has the same
bug — a shared `PresenceThrottle` fix would serve both.)

### C3 — `getShared` returns `undefined` for keys that already exist

The shared-data cache (`sharedCache`) is populated **only** by future `changed$`
session events (`starfish-three.ts:62-68`); nothing reads current state on join.
A peer joining a session where `"bg"` was set before it arrived gets
`getShared("bg") === undefined` until some peer writes it again — even though the
value exists server-side. The README presents `getShared` as a plain cache read
with no hint that the cache starts empty. (`onShared` subscribes to `key$`
directly, so it can behave differently from `getShared` for the same key, which
compounds the confusion.) **Fix:** hydrate known keys on `start()` (or lazily
fetch on first `getShared`/`onShared` for a key via `client.get`), or document
that `getShared` only reflects changes observed since join.

---

## Improvement

### I1 — Hot-path payloads are typed `any`, defeating user type-checking

`on(topic, cb: (payload: any, …))`, `emit(topic, payload: any)`,
`stream(topic, payload: any)`, `sendTo(peerId, payload: any)`, and
`broadcast(payload: any)` (`starfish-three.ts:124/143/147/193/197`) all use `any`.
A payload containing `undefined`, a function, or a `Map` type-checks fine and then
fails or silently corrupts at the wire boundary. For a TypeScript-authored SDK
this throws away the main benefit. **Fix:** use `unknown` (or a shared
JSON-serializable type) for inputs, and consider a payload generic on `on`.

### I2 — `RemoteTexture.texture`/`.video` (and the handle) are typed `unknown`

`RemoteTexture.texture`, `RemoteTexture.video` (`types.ts:52-55`) and the matching
`RemoteTextureHandle` fields (`media-texture.ts:19-22`) are `unknown`. The whole
point is `material.map = rt.texture`, but that only compiles because `map` is
itself loosely typed downstream — users get zero editor help and must cast to do
anything else with the texture or `<video>`. The decoupling from `three` is a
deliberate, defensible design (mirrors the `ThreeLike` seam), but the contract
can still be expressed. **Fix:** parameterize on a `ThreeLike`-derived texture
type, or export a small named interface, so `texture` reads as a `VideoTexture`
rather than `unknown`.

### I3 — `on()`/`onShared()` return `void`; media callbacks return `Unsubscribe`

`onRemoteTexture`/`onRemoteTextureEnded` (`media.ts:136/143`) hand back an
`Unsubscribe`, but `on` (`starfish-three.ts:124`) and `onShared`
(`starfish-three.ts:165`) return nothing — the only way to detach either is the
all-or-nothing `stop()`. Beyond the asymmetry, this is a latent leak: each `on`
call pushes another subscription (and re-subscribes at the SDK level, so
subscribing the same topic twice double-delivers), with no way to undo a single
one. **Fix:** return an `Unsubscribe` from `on`/`onShared` for parity with the
media callbacks, and de-dupe repeat topic subscriptions.

### I4 — Only `on()` is lifecycle-safe; every other verb hits a possibly-disconnected client

`on` queues subscriptions until `start()` (`starfish-three.ts:125-129`), but
`emit`, `stream`, `setShared`, `setPresence`, `sendTo`, `broadcast`, and
`joinPool` all call straight through to the client with no guard. Calling any of
them before `start()` reaches the client while disconnected, with behavior that
differs from the one method that was made defensive. **Fix:** pick one model —
queue all pre-`start()` calls, or document clearly that only subscriptions are
buffered and the rest require a connected client.

### I5 — Pool matchmaking is a fully public feature with no README coverage

`joinPool`, `leavePool`, `PoolOptions`, and `PoolMatchCallback` are exported and
non-trivial (group size, five `mode`s, attributes, filter), yet the README's API
list stops at `sendTo`/`broadcast` and `PeerManager` — no pool section, example,
or mention. A first-class capability is effectively undiscoverable. **Fix:** add
a "Matchmaking / Pools" section with a runnable example and document
`PoolOptions` fields and each `mode`.

### I6 — Public method signatures reference SDK types the adapter never re-exports

`StarfishMedia.share(stream: MediaStreamLike, opts?: ShareOptions): Publication`
(`media.ts:86`) and `shareCamera`/`shareCanvas` expose `ShareOptions`,
`Publication`, and `MediaStreamLike` in their signatures, but `index.ts` doesn't
re-export them. A TypeScript consumer who wants to name the options or the return
value must add a direct dependency on `@driangle/starfish-client` and import from
it — the adapter's public API isn't self-contained. **Fix:** re-export the SDK
types that appear in the adapter's own public signatures.

### I7 — `StarfishMedia.start()`/`stop()` are public but are internal lifecycle hooks

`start()`/`stop()` (`media.ts:65/76`) exist to be driven by `StarfishThree.start()`/
`stop()`. Exposing them invites callers to `sf.media.stop()` mid-session,
desyncing the media plane from the client that still thinks it's live. **Fix:**
make them internal (package-private convention, or move the wiring so the class
doesn't need public start/stop), keeping the shared-media verbs as the surface.

### I8 — The `media` getter throws when media is disabled

`get media()` (`starfish-three.ts:93-97`) throws unless `media` was enabled. A
getter that throws is surprising — logging `sf`, destructuring, or a defensive
`sf.media?.…` all blow up rather than yielding a falsy value, and the
`StarfishMedia` return type gives no hint it can fail. **Fix:** return
`StarfishMedia | null` and let callers null-check, or expose a `hasMedia` boolean
alongside.

### I9 — `joinPool` takes a required positional options object

`joinPool(pool, options, onMatch)` (`starfish-three.ts:174`) makes `options`
mandatory even though every field is optional, forcing `joinPool("lobby", {},
cb)`. Three positional parameters — two of them a config object and a callback —
also sits at the edge of the project's "use an options object past 3 params"
convention. **Fix:** default `options` to `{}` (`options: PoolOptions = {}`), or
fold it into a single `{ pool, onMatch, ...opts }` object.

### I10 — `PeerManager` is exported and documented, but its public method is under-typed

`PeerManager` and `PeerCallbacks` are exported (`index.ts:3,12`) and the README
sells `PeerManager` as a "standalone peer lifecycle tracker" (README:44) — yet
its only real method is `update(presenceMap: Map<string, any>, selfId: string |
null)` (`peer-manager.ts:8`), whose input is a raw SDK-shaped presence map typed
`Map<string, any>`. A "standalone" consumer can't produce that map without
reaching into the SDK, and the `any` value gives no contract on what a presence
entry contains. The p5.js adapter does the identical job with a private static
`toPeers` and exports nothing. **Fix:** either keep the tracker internal for
parity with p5, or, if it stays public, give `update` a typed presence-entry
input and document the standalone flow with an example.

### I11 — `videoTextureFactory`/`applyVideoTexture` are exported but untyped, and diverge from p5

`videoTextureFactory` and `applyVideoTexture` are exported as free functions
(`index.ts:5`), where the p5.js adapter exports only the *types*
(`RemoteVideoFactory`/`RemoteVideoHandle`), not the builder. `applyVideoTexture(
material: unknown, texture: unknown)` (`media-texture.ts:80`) is a fully untyped
two-line `map = texture; needsUpdate = true` — its logic is already reachable via
the typed `StarfishMedia.applyToMaterial(peerId, material)`, so exposing the raw
`unknown/unknown` version adds surface without safety. **Fix:** align with p5 —
keep `applyVideoTexture` internal (callers use `applyToMaterial`), and if
`videoTextureFactory` stays public as an injection seam, document it as such and
tighten `applyVideoTexture`'s signature.

### I12 — Core `StarfishThree` methods and option types carry no JSDoc

The media plane (`StarfishMedia`, `media-texture.ts`) and `MediaOptions`/
`RemoteTexture` are richly documented, but the core class is bare: `start`,
`stop`, `setPresence`, `on`, `emit`, `stream`, `setShared`, `getShared`,
`onShared`, `joinPool`, `leavePool`, `sendTo`, `broadcast`, `eachPeer`, and the
`peers`/`connected`/`clientId` getters have no JSDoc (only `media` does), and the
`StarfishThreeOptions` fields (`url`, `session`, `name`, `meta`, `presence`,
`peers`, `auth`, `reconnect`), `Peer`, `PeerCallbacks`, `PresenceOptions`,
`PoolOptions`, and `PoolMatchCallback` types are undocumented. IDE hover — the
main discovery path for an adapter — shows nothing for the everyday surface.
**Fix:** add one-line JSDoc to the public `StarfishThree` methods and option
fields; the README prose is a good source to lift from.

---

## Nit

- **N1** `leavePool` is `async`/`Promise<void>` but does no async work —
  `client.pool.leave` returns `void` synchronously (`starfish-three.ts:189-191`).
  The signature implies an awaitable teardown that doesn't exist; make it `void`,
  or make it genuinely await (tied to C1).
- **N2** `MediaOptions.iceServers?: unknown[]` (`types.ts:32`) and
  `PoolOptions.filter?: Record<string, string>` (`types.ts:72`) are weakly typed
  and — for `filter` — undocumented; a reader can't tell how `filter` relates to
  `attributes`. Introduce a real `IceServer` type and document `filter`.
- **N3** No error/disconnect surface: `connected` is poll-only and there is no
  `onError`/`onDisconnect`/`onReconnect`, even though the SDK exposes
  `connection$`. A rejected reconnect is invisible to a scene. Consider a minimal
  connection-state callback.
- **N4** `on`/`emit` are ergonomic renames of the SDK's `subscribe`/`publish`,
  but `sf.on(topic, cb)` means something different from `sf.client.on(cb)` (the
  SDK's `on` fires on **every** frame). Since `client` is public, document the
  mapping so users bridging to the raw client aren't surprised.
- **N5** `peers` getter returns the live internal `_peers` array
  (`starfish-three.ts:107-109`), not a copy — a caller can mutate adapter state.
  `remoteTextures()` correctly returns a fresh array; align the two.
- **N6** `setShared` always uses `op: "replace"` (`starfish-three.ts:157-159`). A
  fine simplification for the audience, but document that shared writes are
  whole-value replacements (no partial/merge/add ops surfaced).
- **N7** `RemoteTexture` exposes both `texture` (the `VideoTexture`) and `video`
  (raw `<video>`) (`types.ts:52-55`); document when to reach for which, since both
  are `unknown` and the distinction isn't self-evident.
- **N8** `RemoteTextureHandle.remove()` (`media-texture.ts:23,65`) is the cleanup
  verb, but Three.js's strong idiom for releasing GPU resources is `.dispose()`
  (textures, geometries, materials all use it). A Three developer will expect
  `.dispose()`. Consider renaming (or aliasing) for idiom fit.
- **N9** `stream(topic, payload)` (`starfish-three.ts:147`) overloads
  "stream" — the media plane already uses the word for `MediaStream`/`RemoteStream`/
  `shareCamera`. In a media-capable adapter the data-plane `stream()` reads as a
  media call. Consider `emitUnreliable`/`send` semantics or a name that doesn't
  collide.
- **N10** `StarfishThree.start()` (`starfish-three.ts:71`) has no double-call
  guard, unlike `StarfishMedia.start()` which has a `started` flag
  (`media.ts:66`). A second `start()` re-connects and re-joins. Add the same
  guard for parity.
- **N11** `PoolOptions.mode` (`types.ts:70`) re-declares the SDK's `PoolMode`
  union (`"auto" | "claim" | "mutual" | "propose" | "delegated"`) inline instead
  of importing it. If the SDK adds a mode, the adapter silently drifts. Import and
  reference `PoolMode` from `@driangle/starfish-client`.

---

## Recommended sequencing

1. **Fix the three defects first** (C1 pool leak, C2 presence trailing-drop, C3
   shared-data hydration) — each breaks expected behavior on the everyday path,
   and all three are shared with the p5.js adapter, so a common fix (e.g. a shared
   `PresenceThrottle`, pool-subscription map, and cache hydrator) pays off twice.
2. **Trim and type the surface** (I10 hide/​type `PeerManager`, I11 hide
   `applyVideoTexture`, I1 `any` → `unknown`, I2 typed textures, I6 re-export SDK
   types) so the adapter delivers the safety a typed SDK should and stops
   diverging from p5 without reason.
3. **Make the surface consistent** (I3 return `Unsubscribe`, I4 uniform
   pre-connect handling, I7 hide media lifecycle, I8 non-throwing `media`).
4. **Close the docs gap** (I12 core JSDoc, I5 pools README) and batch the nits
   into the passes that already touch those files. Breaking changes are acceptable
   pre-release, so prefer the correct shape over compatibility.
