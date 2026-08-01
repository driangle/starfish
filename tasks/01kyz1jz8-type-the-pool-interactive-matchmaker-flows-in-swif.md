---
id: "01kyz1jz8"
title: "Type the pool interactive/matchmaker flows in Swift SDK"
status: pending
priority: medium
phase: mvp
dependencies: ["01kxnr7rk"]
tags: ["swift", "sdk", "api", "swift-api-review"]
created_at: 2026-08-01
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

- [ ] **C1** Emit typed events from `Pool.proposals$` and `Pool.claimRejected$`
      (`Pool.swift:12-13`) instead of raw `EventStream<StarfishFrame>` — add
      typed proposal / claim-rejection structs and parse the frame payload in
      `handleFrame` (`Pool.swift:221-225`)
- [ ] **C1** Return a typed `PoolAssignedResult` from `Pool.assign(pool:groups:)`
      (`Pool.swift:176`) instead of a raw `StarfishFrame`
- [ ] **C1** Ensure `PoolAssignedGroup`/`PoolAssignedResult` (`Types.swift:489,499`)
      are actually produced by the assign flow — or delete them if the decision is
      to keep interactive flows frame-based (document that choice)
- [ ] Confirm the typed surface matches the TS/Go pool matchmaker shapes for
      cross-SDK consistency
- [ ] Run the SDK verification suite (`swift build`, `swift test`)

## Acceptance Criteria

- No public pool API hands back a raw `StarfishFrame` for a matchmaker result
- `PoolAssignedResult`/`PoolAssignedGroup` are either emitted by the SDK or removed
- Interactive pool flows (claim/propose/delegated) have a typed, documented surface
- `swift build` and `swift test` pass
