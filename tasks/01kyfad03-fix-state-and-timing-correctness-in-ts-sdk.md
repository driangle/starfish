---
id: "01kyfad03"
title: "Fix state and timing correctness in TS SDK"
status: completed
priority: high
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "bug", "ts-api-review"]
touches: ["sdk/typescript"]
created_at: 2026-07-26
completed_at: 2026-07-29
---

# Fix state and timing correctness in TS SDK

## Objective

Fix the state-lifecycle and timing correctness issues from the API review
(`docs/internal/api-reviews/2026-07-26-ts-sdk.md`): findings **M7, M8, M15, M16** plus related
low-severity items. These leave observable state polluted, over-promise in return
types, or hide failure.

## Tasks

- [x] **M7** `Pool.enter` (`pool.ts:57`) sets `currentPool` before the `await` but
      never resets it if the request rejects/times out, so `handleFrame` keeps
      accepting events for a pool never entered. Wrap in try/catch and restore the
      prior `currentPool` on failure
- [x] **M8** `leave()` (`session.ts:63`, `client.ts:115`) returns `Promise<void>`
      but is fire-and-forget. Either await the server ack (`sendAndWait`) for symmetry
      with `join()`, or make it synchronous (`void`) so the type doesn't over-promise
- [x] **M15** `Clock.sync()` (`clock.ts:46`) silently returns a stale/zero offset when
      no sample yields a `serverTime` — indistinguishable from a real 0 ms sync. Throw
      or return sync quality (successful sample count); also fix `if (serverTime)`
      dropping a legitimate `0`
- [x] **M16** Frame dispatch (`client.ts:80-89`) fires user `on()`/`events$` handlers
      before internal state stores update, so a handler reading `clients$.value` /
      `presence$.value` sees the pre-update snapshot. Update internal state before
      dispatching to user listeners (or document the ordering deliberately)
- [x] Low: document `Clock.at` (offset captured at call time, past targets fire
      immediately); make `Media.subscribe`/`unsubscribe` update the local set on the
      same side of the `await` consistently
- [x] Add tests: failed `pool.enter` clears state; `Clock.sync` failure is signaled;
      handler ordering sees fresh state
- [x] Run the SDK verification suite (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- A failed `pool.enter` leaves no stale `currentPool`; stray pool events are ignored
- `leave()`'s return type matches its actual behavior
- Callers can distinguish a successful clock sync from a failed one
- User handlers observe post-update reactive state (or the ordering is documented)
- Regression tests cover each case; all four SDK checks pass
