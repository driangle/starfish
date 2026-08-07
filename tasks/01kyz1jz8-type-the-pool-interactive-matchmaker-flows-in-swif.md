---
id: "01kyz1jz8"
title: "Type the pool interactive/matchmaker flows in Swift SDK"
status: completed
priority: medium
phase: mvp
dependencies: ["01kxnr7rk"]
tags: ["swift", "sdk", "api", "swift-api-review"]
touches: ["sdk/swift"]
created_at: 2026-08-01
completed_at: 2026-08-01
---

# Type the pool interactive/matchmaker flows in Swift SDK

## Objective

Give the pool interactive/matchmaker flows a typed surface, resolving **C1** from
the API review (`docs/internal/api-reviews/2026-08-01-swift-sdk.md`). Today the
`auto` path is typed (`matched$` → `PoolMatchResult`) but every interactive path
hands back raw `StarfishFrame`, while the typed result structs
`PoolAssignedResult`/`PoolAssignedGroup` are public yet never emitted — a trap
for matchmaker authors.

## Tasks

- [x] **C1** Emit typed events from `Pool.proposals$` and `Pool.claimRejected$`
      — retyped to `EventStream<PoolProposal>` / `EventStream<PoolClaimRejected>`
      (`Pool.swift`), added the two structs (`Types.swift`), and parse the payload
      in `handleFrame`. Shapes match the spec (§7.7) and the TS `proposal$`/
      `claimRejected$` streams
- [x] **C1** Return a typed `PoolAssignedResult` from `Pool.assign(pool:groups:)`
      instead of a raw `StarfishFrame` — parses the `{pool, matched:[{group,session}]}`
      assign response (spec §7.8) via `parseAssignedResult`
- [x] **C1** `PoolAssignedGroup`/`PoolAssignedResult` are now produced by the
      assign flow (kept, not deleted — they map exactly to the documented wire
      response); added doc comments
- [x] Confirm the typed surface matches the TS/Go pool matchmaker shapes —
      `PoolProposal {pool,from,attributes?}` and `PoolClaimRejected {pool,target}`
      match TS exactly. `assign` returning a typed result **leads** TS (which still
      returns a raw frame — a TS gap worth aligning later). Go SDK has no pool
      module yet. Plural `proposals$` vs TS singular `proposal$` left to the naming
      pass in `01kyz1jz9` (I5)
- [x] Run the SDK verification suite — `swift build` + `swift test` pass;
      152 tests, 0 failures (21 integration skipped, need a live server)

## Acceptance Criteria

- No public pool API hands back a raw `StarfishFrame` for a matchmaker result
- `PoolAssignedResult`/`PoolAssignedGroup` are either emitted by the SDK or removed
- Interactive pool flows (claim/propose/delegated) have a typed, documented surface
- `swift build` and `swift test` pass
