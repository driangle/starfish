---
title: "Evaluate public API of Swift SDK for professional conventions"
id: "01kxnr7rk"
phase: mvp
status: completed
priority: medium
type: chore
tags: ["api-review", "swift", "sdk"]
touches: ["docs"]
created_at: "2026-07-16"
dependencies: ["01kx31rc3"]
completed_at: 2026-08-01
---

# Evaluate public API of Swift SDK for professional conventions

## Objective

Review all public types, protocols, and functions of the Swift SDK (`sdks/swift/`) to ensure they follow professional API design conventions and Swift API Design Guidelines. Identify naming issues, unclear interfaces, and patterns that deviate from Apple/Swift community standards.

## Process

Use the **`api-review`** skill (`.claude/skills/api-review/SKILL.md`) — it defines
the required output location, naming, report structure, and follow-up tasks that
all API reviews in this repo share. In brief:

- Write the internal-only report to
  `docs/internal/api-reviews/<YYYY-MM-DD>-swift-sdk.md` (date = when the review is
  done; excluded from the public docs site via `srcExclude: ["internal/**"]`).
- Structure it like the existing reviews in `docs/internal/api-reviews/`: header
  line, summary, public-symbol inventory, findings with stable IDs grouped by
  severity (`C#`/`I#`/`N#` = critical/improvement/nit), each anchored to
  `file:line` with a fix.
- Link the report back here under a `## Findings` section, then create themed
  follow-up remediation tasks that cite the finding IDs.

## Tasks

- [x] Inventory all public symbols (classes, structs, enums, protocols, functions)
- [x] Check naming conventions: Swift API Design Guidelines compliance, clarity at call site
- [x] Review function signatures: argument labels, parameter naming, defaults
- [x] Evaluate type design: value vs reference semantics, protocol conformance
- [x] Check error handling: typed errors, throwing vs Result, descriptive messages
- [x] Review access control: appropriate use of public/internal/private
- [x] Assess API surface area: is anything public that should be internal?
- [x] Check documentation: DocC-compatible comments on public APIs
- [x] Create a summary of findings with recommended changes

## Acceptance Criteria

- All public symbols have been catalogued and reviewed
- A written summary of issues and recommendations exists
- Each issue is categorized by severity (critical, improvement, nit)

## Findings

Full review: [`docs/internal/api-reviews/2026-08-01-swift-sdk.md`](../docs/internal/api-reviews/2026-08-01-swift-sdk.md)
(internal-only; excluded from the docs site).

The Swift surface is in good shape — `StarfishError` is a proper `Error` and the
API is broadly doc-commented (both better than the Python SDK). 1 critical, 7
improvements, 8 nits, clustered in access control, pool typing, non-idiomatic
conventions, and cross-SDK drift.

- **C1** — Pool interactive/matchmaker flows are untyped (`assign`/`proposals$`/
  `claimRejected$` return raw `StarfishFrame`) and the typed `PoolAssignedResult`/
  `PoolAssignedGroup` exports are never emitted.
- **I1** — internal `Connection` transport is `public` and fully constructible.
- **I2** — reactive primitives exposed writable; no `ReadonlyObservable` (unlike TS).
- **I3** — `StarfishClient` duplicates each subsystem's surface with flat accessors.
- **I4** — server error codes stringly-typed despite a `ServerErrorCode` enum.
- **I5** — `$`-suffixed public properties aren't Swift-idiomatic.
- **I6** — `AnyCodable.value: Any` forces untyped casts; no typed accessors.
- **I7** — cross-SDK naming drift (`PoolMatchResult` vs TS `PoolMatchedEvent`, etc.).
- **N1–N8** — dead `StarfishFrameError`, unused error codes, RTC casing, `v`/`ts`
  fields, `Task` cancel handle, nil-vs-throw, undocumented enums, `enterPool` label.

Follow-up remediation tasks created:

- `01kyz1jz7` — Tighten access control and reactive surface in Swift SDK (I1, I2, N1, N2)
- `01kyz1jz8` — Type the pool interactive/matchmaker flows in Swift SDK (C1)
- `01kyz1k4s` — Add typed error and payload accessors in Swift SDK (I4, I6)
- `01kyz1jz9` — Improve API consistency, naming and docs in Swift SDK (I3, I5, I7, N3–N8)
