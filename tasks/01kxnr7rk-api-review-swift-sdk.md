---
title: "Evaluate public API of Swift SDK for professional conventions"
id: "01kxnr7rk"
phase: mvp
status: pending
priority: medium
type: chore
tags: ["api-review", "swift", "sdk"]
created_at: "2026-07-16"
dependencies: ["01kx31rc3"]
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

- [ ] Inventory all public symbols (classes, structs, enums, protocols, functions)
- [ ] Check naming conventions: Swift API Design Guidelines compliance, clarity at call site
- [ ] Review function signatures: argument labels, parameter naming, defaults
- [ ] Evaluate type design: value vs reference semantics, protocol conformance
- [ ] Check error handling: typed errors, throwing vs Result, descriptive messages
- [ ] Review access control: appropriate use of public/internal/private
- [ ] Assess API surface area: is anything public that should be internal?
- [ ] Check documentation: DocC-compatible comments on public APIs
- [ ] Create a summary of findings with recommended changes

## Acceptance Criteria

- All public symbols have been catalogued and reviewed
- A written summary of issues and recommendations exists
- Each issue is categorized by severity (critical, improvement, nit)
