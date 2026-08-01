---
id: "01kyz1k4s"
title: "Add typed error and payload accessors in Swift SDK"
status: pending
priority: medium
phase: mvp
dependencies: ["01kxnr7rk"]
tags: ["swift", "sdk", "api", "swift-api-review"]
created_at: 2026-08-01
---

# Add typed error and payload accessors in Swift SDK

## Objective

Replace stringly-typed reads with typed accessors, resolving **I4** and **I6**
from the API review (`docs/internal/api-reviews/2026-08-01-swift-sdk.md`). Both
already have the underlying types in place — the accessors just don't expose them.

## Tasks

- [ ] **I4** Add `var serverErrorCode: ServerErrorCode?` on `StarfishError`
      alongside the existing `serverCode: String?` (`StarfishError.swift:27`), so
      consumers can `switch error.serverErrorCode { case .dataConflict: … }`
      instead of comparing `serverCode == ServerErrorCode.dataConflict.rawValue`.
      Update the doc example (`StarfishError.swift:56-59`)
- [ ] **I6** Add typed accessors on `AnyCodable` (`Types.swift:6`) —
      `stringValue`, `intValue`, `boolValue`, `doubleValue`, `arrayValue`,
      `dictValue` — so payload/attribute reads don't require
      `value as? T` at every call site; document the `Any`/`Sendable` boxing
- [ ] Consider consolidating `StarfishFrame.payloadString`/`payloadInt`/
      `payloadValue` (`Types.swift:601-618`) on top of the new `AnyCodable` accessors
- [ ] Run the SDK verification suite (`swift build`, `swift test`)

## Acceptance Criteria

- `StarfishError` exposes a typed `ServerErrorCode?`; no `.rawValue` comparisons
  needed to branch on server errors
- `AnyCodable` offers typed accessors covering the JSON scalar/array/object cases
- `swift build` and `swift test` pass
