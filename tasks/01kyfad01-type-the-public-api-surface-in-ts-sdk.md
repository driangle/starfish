---
id: "01kyfad01"
phase: mvp
title: "Type the public API surface in TS SDK"
status: pending
priority: medium
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "api", "ts-api-review"]
created_at: 2026-07-26
---

# Type the public API surface in TS SDK

## Objective

Tighten the public type surface per the API review
(`docs/internal/api-reviews/2026-07-26-ts-sdk.md`), covering findings **M3, M5, M6, M10, M11**.
Today the API leaks `any`, hides input types inline, emits anonymous event types,
returns raw protocol frames, and types error codes as bare strings — all of which
weaken call-site type safety and force consumers to reverse-engineer shapes.

## Tasks

- [ ] **M3** Replace `payload: any` on `publish`/`send`/`broadcast` with `unknown`
      (or a JSON-serializable type); add `Presence<T>` / `DataResult<T>` generics and
      optional payload generics on stream accessors so inbound payloads can be typed
- [ ] **M5** Extract and export named types for inline option bags: `GetOptions`,
      a shared `DataScope = "self" | "session"` union (reused by `SaveOptions`,
      `DataResult`, `get`), and `AuthOptions` (currently inline on `StarfishClientOptions.auth`)
- [ ] **M6** Define and export `PoolProposalEvent` and `PoolClaimRejectedEvent` for
      `proposal$` / `claimRejected$` (currently anonymous inline object types)
- [ ] **M10** Return typed result objects (`JoinResult`, `SubscribeResult`,
      `PoolEnterResult`) instead of `Promise<StarfishFrame>` from `join`, `subscribe`,
      `pool.enter`, `pool.assign`; keep the raw frame reachable only via `on`/`events$`
- [ ] **M11** Export a `StarfishErrorCode` union of known codes and type
      `StarfishError.code` as it (still allow forward-compat via `| (string & {})` if desired)
- [ ] Update `index.ts` exports for all new named types
- [ ] Run the SDK verification suite (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- No `any` on the public input surface; inbound payloads are typeable via generics
- All public option/event/result shapes are named, exported types (no anonymous inline)
- `StarfishError.code` is a typed union; consumers can exhaustively switch
- All four SDK checks pass
