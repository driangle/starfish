# TypeScript SDK — Public API Review

_Task: `01kxnr7p9` · Reviewed: 2026-07-26 · Scope: everything exported from `src/index.ts`_

Six independent reviews (clarity/naming, data-model consistency, composability,
predictability/purity, edge-case handling, correctness) were run over the public
surface and their findings were deduplicated and verified against the source.

## Summary

- **Total findings: 34** (deduplicated) — High: 6 · Medium: 17 · Low: 11
- The single biggest lever is the **participant-identity type family** — one
  design fix collapses four overlapping problems.
- Two genuine defects sit behind the "reactive" facade: a **subscription leak**
  in `messagesFrom$`/`events$(filter)`, and **public mutability of internal
  state** via `Observable.set`.
- The connection layer has three robustness gaps (**no connect timeout**,
  **unguarded `JSON.parse`**, **unenforced WS size limit**) that surface as hangs
  or crashes rather than typed errors.

---

## High severity

### H1 — Participant identity is modeled by four overlapping, hand-duplicated types

`ClientIdentity {name,role,meta}` (`types.ts:77`), `JoinOptions
{name,role,meta,create}` (`types.ts:117`), `ClientInfo {id,name,role,meta}`
(`types.ts:124`), and `PoolMember {id,attributes}` (`pool-types.ts:5`) all
describe "a participant" but share no structure. Adding a field to
`ClientIdentity` silently drifts from three siblings. Worse, the metadata bag is
`meta` in the session/messaging plane (5 types) but `attributes` in the pool
plane (`PoolMember`, `PoolEnterOptions`, `proposal$`), and a peer is `ClientInfo`
in `peers$` but `PoolMember` in `PoolMatchedEvent.peers` — so a client matched
via a pool must manually reconcile `id`/`attributes` → `ClientInfo`/`meta`.
**Fix:** `interface JoinOptions extends ClientIdentity { create?: boolean }`,
`interface ClientInfo extends ClientIdentity { id: string }`, align `PoolMember`
with `ClientInfo`, and pick one metadata name (`meta`).
_(clarity #8, data-model High×3, composability #10)_

### H2 — `messagesFrom$(peerId)` and `events$(filter)` leak a subscription on every call

`messaging.ts:28-36` and `events.ts:11-25` each build a **new** `EventStream` and
permanently `subscribe()` to the parent with no teardown. The `Unsubscribe` the
caller gets back only detaches the caller's listener; the internal bridge stays
forever. Repeated per-peer/per-filter calls grow listeners unboundedly, and
`messagesFrom$(x) !== messagesFrom$(x)` while the memoized `topic$(x) ===
topic$(x)` — inconsistent identity for identically-shaped `$` accessors.
**Fix:** memoize by key like `topic$`/`key$`, or return a disposable that also
tears down the bridge. (Blocked cleanly once combinators exist — see M9.)
_(composability #6, predictability #5, edge #7, correctness #2/#3)_

### H3 — `Observable.set()` is public; the client hands out its live internal state

`emitter.ts:26` exposes `set()` publicly, and the client returns its own live
Observables directly (`connection$`, `clients$`, `peers$`, `presence$`,
`pool.members$`). Any consumer can call `client.connection$.set("connected")` or
`client.pool.members$.set([])` and corrupt/desync SDK state.
**Fix:** expose a read-only view (`subscribe`/`value` only) publicly and keep
`set()` internal — e.g. split into `ReadonlyObservable` (public) and `Subject`
(internal). _(predictability #1)_

### H4 — `connect()` has no establishment timeout and no concurrency guard

`connection.ts:34-70`. The promise resolves via `ws.onopen`; if the socket hangs
without firing `onopen`/`onerror` (a common failure mode) it **never settles** —
the 10s timeout only covers post-open requests. And `connect()` unconditionally
does `this.ws = createWebSocket()`, so a manual `connect()` racing an auto-reconnect
(`scheduleReconnect` → `connect()`, `connection.ts:176`) creates two sockets; the
orphaned one's handlers still mutate shared state.
**Fix:** add a connect timeout that rejects with a `StarfishError`, and
short-circuit/cancel when a connect is already in flight.
_(edge #2, correctness #5)_

### H5 — Inbound-frame `JSON.parse` is unguarded

`connection.ts:64` — `onmessage` does `JSON.parse(data)` with no try/catch and no
shape validation. A malformed/non-JSON server frame throws inside the WS callback
(uncaught) and there is no validation before the frame is dispatched to handlers.
**Fix:** wrap in try/catch; drop or emit a typed error on invalid frames.
_(edge #3)_

### H6 — `MAX_WS_MESSAGE_SIZE` is defined but never enforced

`limits.ts:3` declares a 64 KB WS limit that grep finds used nowhere. The RTC path
(`rtc.ts`), `data.save`, and `presence.set` all enforce their size limits, but
`connection.send` (`connection.ts:88`) only calls `validateSerializable` — so an
oversized `publish`/`send`/`broadcast` is silently serialized and sent, then
dropped or tears down the socket, with no client-side `PAYLOAD_TOO_LARGE`.
**Fix:** enforce `MAX_WS_MESSAGE_SIZE` in `connection.send` for parity.
_(edge #1)_

---

## Medium severity

### M1 — Inconsistent handling of "RTC not enabled"

Four strategies for one precondition (`client.ts:176-193`): `rtcPeers$` returns
`null`, `getPeerConnection()` returns `null`, `connectRTC()`/`disconnectRTC()`
**throw**, and the `media` **getter throws**. A getter that throws is especially
surprising (`Media` type gives no hint it can fail; destructuring/logging can
blow up). **Fix:** pick one convention; make `media` a method `getMedia()` or
return `Media | null`. _(predictability #2/#3, clarity)_

### M2 — Two `on()` methods with different shapes; media uses string events, not `$` streams

`StarfishClient.on(callback)` (`client.ts:197`) subscribes to all frames with no
event name, while `Media.on("stream"|"streamended", cb)` (`media.ts:62`) uses
`on(event, cb)`. Media's add/remove events are the only event source in the SDK
that isn't a subscribable stream, so they can't be composed/filtered with the
rest. **Fix:** rename the client method to `onFrame`/`subscribeFrames`, and
replace `Media.on` with `streamAdded$` / `streamEnded$` streams.
_(clarity #1/#5, composability #9)_

### M3 — Untyped payloads: `any` on inputs, no generics on outputs

`publish`/`send`/`broadcast` take `payload: any` (`client.ts:130/136/145`),
defeating call-site type-checking (a payload with `undefined`/functions
type-checks but throws at runtime). Inbound streams are `EventStream<StarfishFrame>`
with `payload?: Record<string,unknown>` and no type parameter. Presence is
`Map<string, any>` end-to-end (`presence.ts:12/14`, `client.ts:154`).
**Fix:** use `unknown` (or a JSON-serializable type) for inputs; add generic
`Presence<T>` / `DataResult<T>` and optional payload generics on stream accessors.
_(correctness #6/#7, composability #7, data-model)_

### M4 — `validateSerializable` gives false confidence

`validate.ts:8-52` accepts any keyless object, so `Map`/`Set` pass but
`JSON.stringify` → `{}` (total data loss), `Date` round-trips asymmetrically, and
`NaN`/`Infinity` pass but serialize to `null` (silent corruption). Affects
`data.save`, `presence.set`, and RTC frames. **Fix:** reject non-plain objects
and non-finite numbers with an actionable message. _(edge #4)_

### M5 — Data-access input types are asymmetric; `get` uses an inline anonymous type

`save(options: SaveOptions)` vs `get(options: { key; scope: "self"|"session" })`
(`client.ts:157/160`). Callers can't import `get`'s param type, and the `scope`
union is hand-spelled a third time (also in `SaveOptions`, `DataResult`).
**Fix:** export `GetOptions` and a shared `DataScope = "self" | "session"` union
reused by all three. Same pattern: `auth?: {type; token?}` (`types.ts:87`) is
inline while its siblings `reconnect`/`rtc` are named — extract `AuthOptions`.
_(data-model, clarity note)_

### M6 — Pool event payloads are partly named, partly anonymous

`matched$` emits exported `PoolMatchedEvent`, but `proposal$` and `claimRejected$`
emit inline object types (`pool.ts:16-21`). Since `Pool` is exported, subscribers
have no importable type for those events. **Fix:** define and export
`PoolProposalEvent` and `PoolClaimRejectedEvent`. _(data-model)_

### M7 — `Pool.enter()` never resets `currentPool` on failure

`pool.ts:57` sets `this.currentPool = poolName` before `await sendAndWait` (by
design, to catch an immediate `matched`), but has no `catch`. If the enter
rejects/times out, `currentPool` stays set, so `handleFrame` keeps accepting
events for a pool never actually entered. **Fix:** try/catch and restore the
prior `currentPool` on failure. _(predictability #7, correctness #4)_

### M8 — `leave()` is `async` but fire-and-forget

`session.ts:63-80` / `client.ts:115` — `leave()` returns `Promise<void>` but uses
`connection.send()` and clears state synchronously; the promise resolves before
the server acknowledges, unlike `join()` which uses `sendAndWait`. **Fix:** await
the leave ack for symmetry, or make it synchronous (`void`). _(predictability #4)_

### M9 — Reactive primitives have zero combinators

`Observable`/`EventStream` expose only `subscribe`/`set`/`emit` (`emitter.ts`).
No `map`/`filter`/`pipe`/`combineLatest`. The SDK itself hand-rolls `filter`
(`messagesFrom$`, `events$`) because of this — the root cause of H2. **Fix:** add
a minimal `.map()`/`.filter()` returning the same primitive, plus a shared
exported `Subscribable<T>` interface both implement (enables user-side generic
helpers). _(composability #1/#2/#3)_

### M10 — Protocol `StarfishFrame` leaks as a return type

`join`, `subscribe`, `pool.enter`, `pool.assign` return `Promise<StarfishFrame>`
(`client.ts:112/121`, `pool.ts:28/102`). The useful result is buried in
`response.payload` (e.g. `join` already applies `payload.clients` internally but
hands back a raw frame). These returns can't feed any typed API. **Fix:** return
typed result objects (`JoinResult`, `SubscribeResult`, `PoolEnterResult`); keep
the raw frame available only via `on`/`events$`. _(composability #8)_

### M11 — `StarfishError.code` is an untyped `string`

`types.ts:6-17`. Consumers can't exhaustively `switch` on error codes
(`NO_SESSION`, `RTC_NOT_ENABLED`, `PAYLOAD_TOO_LARGE`, `REQUEST_TIMEOUT`, …).
**Fix:** export a `StarfishErrorCode` union and type `code` as it. _(clarity)_

### M12 — `validateTopicName` measures UTF-16 length, not bytes

`limits.ts:21` uses `topic.length` while every other limit uses UTF-8
`byteLength`, and the message says "characters." Multibyte topics that are valid
client-side get rejected by a byte-limited server (and vice-versa). **Fix:**
measure `new TextEncoder().encode(topic).byteLength`. _(correctness #1)_

### M13 — Injected-factory seams are inconsistently named and typed

`StarfishClientOptions.ws?: WebSocketFactory` (optional, `ws`) vs
`RTCOptions.factory: RTCPeerConnectionFactory` (required, `factory`) — same
concept, different name/optionality (`types.ts:85`, `rtc-types.ts:58`). And
`iceServers` is configurable in two overlapping places, both typed `any[]`.
**Fix:** align names/optionality; introduce a real `IceServer` type with one
source of truth. _(data-model)_

### M14 — Inconsistent subsystem layering

`presence`/`pool`/`media` are first-class objects via getters, but topics,
messaging, and data are flattened onto the client as loose methods and their
classes aren't exported (`client.ts:121-168`). You can pass `client.pool` to a
helper but not "the messaging subsystem." **Fix:** pick one pattern — expose
`client.data`/`client.messaging`/`client.topics` as objects, or flatten all.
_(composability #5)_

### M15 — `Clock.sync()` silently returns a stale/zero offset on total failure

`clock.ts:46-52` — if no sample yields a `serverTime`, it returns the previous
`_offset` (0 on first call) with no signal, indistinguishable from "synced to
0 ms." **Fix:** throw, or return sync quality (successful sample count).
_(predictability #8, correctness #10 — also `if (serverTime)` drops a legit `0`)_

### M16 — Frame dispatch fires user handlers before internal state updates

`client.ts:80-89` — `dispatchFrame` calls `_events.dispatch` first, then updates
`_session`/`_presence`/`_pool`. A handler registered via `on()`/`events$` that
reads `clients$.value`/`presence$.value` for the same frame sees the pre-update
snapshot. Significant and undocumented. **Fix:** update state before dispatching
to user listeners, or document the ordering. _(predictability #9)_

### M17 — `Data.save`/`get` return unvalidated casts of the server response

`data.ts:76-104` builds `DataResult` from `response.payload!.key as string`, etc.
A malformed/absent payload yields a `DataResult` with `undefined` fields typed as
`string`/`number`, or a raw `TypeError` from the `!` assertion — not the
documented return contract. Same pattern in the handshake (`connection.ts:129-133`).
**Fix:** validate the response shape and throw a `StarfishError`.
_(predictability #12, correctness #9, edge #17)_

---

## Low severity (naming & polish)

- **L1** `connection$` emits `ConnectionState`, not a connection → `connectionState$` (`client.ts:90`).
- **L2** `changed$` / `key$` are vague at the top level → `dataChanged$` / `keyChanges$(key)` (`client.ts:163/166`).
- **L3** `save`/`get` is a mismatched verb pair; `get` reads as a property getter → `read`/`write` or `getData`/`saveData`.
- **L4** `clients$` (includes self) vs `peers$` (excludes self) — distinction invisible in the names; document or rename `allClients$`/`otherClients$` (`client.ts:106/109`).
- **L5** `Media.on("streamended")` casing is inconsistent → `"streamEnded"`/`"stream-ended"` (`media.ts:62`).
- **L6** `DeliveryOptions.reliability: "latest"` — `"latest"` is coalescing, not reliability; move to `retention?` or rename field to `mode` (`types.ts:20`).
- **L7** Time/size fields omit units → `baseDelayMs`/`maxDelayMs`/`ttlMs` (or JSDoc) (`types.ts:31/73-74`).
- **L8** `StarfishHeader.v?: 1` — opaque abbreviation on a public type → `version` (wire-name can stay `v`) (`types.ts:36`).
- **L9** `Clock.at(serverTime, cb)` is terse and returns an env-specific timer type → `scheduleAt`/`runAt`, return an `Unsubscribe`-style cancel (`clock.ts:54`).
- **L10** `RTCOptions.factory` → `peerConnectionFactory`; `DataOp` mixes namespaced (`set.add`) and bare (`replace`) grammars — document or normalize.
- **L11** Divergent shapes for the same concept: `send(to: string|string[])` vs `ShareOptions.to: string[]`; `RemoteStream.topic: string|null` vs `ShareOptions.topic?: string` (null vs undefined); `ConnectionState` vs `RTCPeerState` overlap-but-diverge; `join` (session) vs `enter` (pool). Pick one per pair or document the divergence deliberately.

Also worth a boundary check (Low): empty-string topics/keys/session/pool names
are accepted and sent unvalidated; `pool.enter` `groupSize` and `pool.assign`
`groups` are unvalidated; `computeReconnectDelay` doesn't clamp negative delays;
no `AbortSignal`/cancellation on any long-running op; `subscribe(topic, cb)`
callbacks aren't removed on `unsubscribe`; `Media.subscribe`/`unsubscribe` mutate
the local set on opposite sides of the `await`.

---

## Recommended sequencing

1. **Fix the two real defects first** (H2 leak, H3 encapsulation) — they cause
   unbounded growth and state corruption in normal use.
2. **Harden the connection layer** (H4/H5/H6) — hangs and crashes should be typed
   errors.
3. **Land the identity-type refactor** (H1) — one change, four problems gone; do
   it before publishing since it touches many exported types.
4. Then work Medium items, batching the naming nits (Low) into the same passes
   that already touch those files. Breaking changes are acceptable pre-1.0
   (project is unreleased), so prefer the correct shape over compatibility.
