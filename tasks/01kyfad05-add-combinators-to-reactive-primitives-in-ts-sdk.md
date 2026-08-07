---
id: "01kyfad05"
phase: mvp
title: "Add combinators to reactive primitives in TS SDK"
status: completed
priority: low
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "api", "ts-api-review"]
touches: ["sdk/typescript"]
created_at: 2026-07-26
completed_at: 2026-08-06
---

# Add combinators to reactive primitives in TS SDK

## Objective

Address finding **M9** from the API review (`docs/internal/api-reviews/2026-07-26-ts-sdk.md`).
`Observable`/`EventStream` (`emitter.ts`) expose only `subscribe`/`set`/`emit` — no
`map`/`filter`/`combineLatest` — so every derivation must be hand-rolled. The SDK
itself hand-rolls `filter` in `messagesFrom$` and `events$`, which is the root cause
of the H2 subscription leak. Minimal combinators make the reactive surface composable
while keeping the SDK RxJS-free (see `docs/adr/0001-lightweight-reactive-primitives.md`).

## Tasks

- [x] Add `.map()` and `.filter()` to both `Observable` and `EventStream`, returning
      the same primitive and correctly propagating unsubscription to the source
- [x] Add a static `combineLatest` (and optionally `scan`) for `Observable`
- [x] Export a shared `Subscribable<T>` interface (`{ subscribe(cb): Unsubscribe }`)
      implemented by both primitives, so consumers can write stream-generic helpers
- [x] Re-implement `messagesFrom$` / `events$(filter)` in terms of `.filter()` (coordinate
      with the H2 leak-fix task `01kyfabfb` so they share one correct implementation)
- [x] Consider `EventStream.hold(initial): Observable` / `Observable.asStream()` to let
      the two primitives interoperate for stateful views
- [x] Add tests for operator behavior and unsubscription propagation
- [x] Run the SDK verification suite (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- `Observable`/`EventStream` support `map`/`filter` with correct teardown
- A shared exported `Subscribable<T>` interface exists and is implemented by both
- Derived streams are built from combinators (no ad-hoc leaking subscriptions)
- Operator and teardown behavior is tested; all four SDK checks pass
