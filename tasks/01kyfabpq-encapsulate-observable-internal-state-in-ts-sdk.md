---
id: "01kyfabpq"
title: "Encapsulate Observable internal state in TS SDK"
status: pending
priority: high
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "api", "ts-api-review"]
created_at: 2026-07-26
---

# Encapsulate Observable internal state in TS SDK

## Objective

Fix finding **H3** from the API review (`sdks/typescript/docs/api-review.md`).
`Observable.set()` (`emitter.ts:26`) is public, and `StarfishClient` hands out its
live internal Observables directly — `connection$`, `clients$`, `peers$`,
`presence$`, `pool.members$` (`client.ts:90/106/109/154`, `presence.ts:14`,
`pool.ts:14`). Any consumer can call `client.connection$.set("connected")` or
`client.pool.members$.set([])` and corrupt/desync SDK state. Public reactive state
should be read-only from outside.

## Tasks

- [ ] Introduce a read-only public view (e.g. `ReadonlyObservable<T>` exposing only
      `value` + `subscribe`) and keep the mutable `set()` on an internal `Subject`/
      `Observable`
- [ ] Return the read-only type from all public getters that currently expose a live
      internal `Observable` (`connection$`, `clients$`, `peers$`, `presence$`,
      `members$`, `remote$`, `rtcPeers$`)
- [ ] Update `index.ts` exports so the public reactive type is the read-only one;
      keep the writable primitive internal
- [ ] Confirm the internal code paths (dispatch/handleFrame) still write via the
      internal `set`
- [ ] Add a test asserting a consumer cannot mutate exposed state (no `set` on the
      returned type)
- [ ] Run the SDK verification suite (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- Public reactive state is not externally mutable; `set()` is not reachable through
  the public API
- Internal state updates still function; reactive subscribers still receive updates
- All four SDK checks pass
