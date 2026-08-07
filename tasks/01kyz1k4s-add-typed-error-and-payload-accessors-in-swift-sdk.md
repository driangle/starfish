---
id: "01kyz1k4s"
title: "Add typed error and payload accessors in Swift SDK"
status: completed
priority: medium
phase: mvp
dependencies: ["01kxnr7rk"]
tags: ["swift", "sdk", "api", "swift-api-review"]
touches: ["sdk/swift"]
created_at: 2026-08-01
completed_at: 2026-08-01
---

# Add typed error and payload accessors in Swift SDK

## Objective

Replace stringly-typed reads with typed accessors, resolving **I4** and **I6**
from the API review (`docs/internal/api-reviews/2026-08-01-swift-sdk.md`). Both
already have the underlying types in place — the accessors just don't expose them.

## Tasks

- [x] **I4** Added `var serverErrorCode: ServerErrorCode?` on `StarfishError`
      (`serverCode.flatMap(ServerErrorCode.init(rawValue:))`), kept raw `serverCode`
      for unrecognized codes, and refreshed both doc examples to the typed
      `error.serverErrorCode == .projectLockdown` form
- [x] **I6** Added typed accessors on `AnyCodable` — `stringValue`, `intValue`,
      `boolValue`, `doubleValue` (with Int→Double promotion), `arrayValue`,
      `dictValue` — in a documented extension noting the `Any`/`Sendable` boxing
- [x] Consolidated `StarfishFrame.payloadString`/`payloadInt` on top of the new
      accessors (`payloadValue` still returns the raw `Any?`); behavior unchanged
- [x] Added unit tests (AnyCodable scalar + array/dict accessors; `serverErrorCode`
      in the pool policy-not-found test) and ran the suite — `swift build` +
      `swift test` pass; 154 tests, 0 failures (21 integration skipped)

## Acceptance Criteria

- `StarfishError` exposes a typed `ServerErrorCode?`; no `.rawValue` comparisons
  needed to branch on server errors
- `AnyCodable` offers typed accessors covering the JSON scalar/array/object cases
- `swift build` and `swift test` pass
