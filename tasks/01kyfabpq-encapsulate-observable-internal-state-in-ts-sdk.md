---
id: "01kyfabpq"
title: "Encapsulate Observable internal state in TS SDK"
status: completed
priority: high
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "api", "ts-api-review"]
touches: ["sdk/typescript", "adapters"]
created_at: 2026-07-26
completed_at: 2026-07-29
---

# Encapsulate Observable internal state in TS SDK

## Objective

Fix finding **H3** from the API review (`docs/internal/api-reviews/2026-07-26-ts-sdk.md`).
`Observable.set()` (`emitter.ts:26`) is public, and `StarfishClient` hands out its
live internal Observables directly — `connection$`, `clients$`, `peers$`,
`presence$`, `pool.members$` (`client.ts:90/106/109/154`, `presence.ts:14`,
`pool.ts:14`). Any consumer can call `client.connection$.set("connected")` or
`client.pool.members$.set([])` and corrupt/desync SDK state. Public reactive state
should be read-only from outside.

## Tasks

- [x] Introduce a read-only public view (e.g. `ReadonlyObservable<T>` exposing only
      `value` + `subscribe`) and keep the mutable `set()` on an internal `Subject`/
      `Observable`
- [x] Return the read-only type from all public getters that currently expose a live
      internal `Observable` (`connection$`, `clients$`, `peers$`, `presence$`,
      `members$`, `remote$`, `rtcPeers$`)
- [x] Update `index.ts` exports so the public reactive type is the read-only one;
      keep the writable primitive internal
- [x] Confirm the internal code paths (dispatch/handleFrame) still write via the
      internal `set`
- [x] Add a test asserting a consumer cannot mutate exposed state (no `set` on the
      returned type)
- [x] Run the SDK verification suite (`npm run check`, `lint`, `format:check`, `test`)

## Resolution

Introduced `ReadonlyObservable<T>` (`value` + `subscribe` only) in `emitter.ts`;
`Observable<T> implements ReadonlyObservable<T>` and keeps `set()` as the internal
writable primitive. The public surface now hands out only the read-only view, so
`set()` is unreachable through the public API (enforced at compile time).

- **`client.ts`** — `connection$`, `clients$`, `peers$`, `presence$`, `rtcPeers$`
  getters return `ReadonlyObservable<T>`. `Observable` import dropped.
- **`media.ts`** — `remote$` returns `ReadonlyObservable<RemoteStream[]>`.
- **`presence.ts` / `pool.ts`** — these classes are exported and used directly, so
  the writable field became private (`_presence$` / `_members$`) and is exposed via
  a `ReadonlyObservable` getter. Internal `handleFrame`/`clear`/`enter` writes go
  through the private writable field — verified working by existing
  `presence.test.ts` / `pool.test.ts` (subscribers still receive updates).
- **`rtc.ts` / `media-receiver.ts`** — not exported; their `Observable` fields stay
  writable internally and are only surfaced read-only via the client/media getters.
- **`index.ts`** — exports `type ReadonlyObservable`. `Observable` (the writable
  primitive) remains exported because the p5js/threejs adapters legitimately
  construct one in their test doubles; it is no longer handed out as live client
  state.
- **Adapters** — `MediaCapableClient.peers$` in the p5js and threejs `media.ts`
  now types the (read-only) client stream as `ReadonlyObservable<ClientInfo[]>`.
  Both adapter packages `check` + `test` green.

**Test:** `src/reactive-encapsulation.test-d.ts` — a vitest type-level test
(`toEqualTypeOf`) asserting every public reactive getter is `ReadonlyObservable`,
not `Observable`. Wired via `vitest`'s `typecheck` using a dedicated
`tsconfig.typecheck.json` (the build/`check` tsconfig excludes `*.test-d.ts` so
they never emit to `dist`). Verified the guard actually fails when a getter
regresses to `Observable` (a plain `@ts-expect-error`/`not.toHaveProperty` guard
was rejected because it silently passed).

All four SDK checks pass (`check`, `lint`, `format:check`, `test` — 237 runtime +
type tests).

## Acceptance Criteria

- Public reactive state is not externally mutable; `set()` is not reachable through
  the public API
- Internal state updates still function; reactive subscribers still receive updates
- All four SDK checks pass
