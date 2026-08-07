---
title: "Evaluate public API of TypeScript SDK for professional conventions"
id: "01kxnr7p9"
status: completed
priority: medium
type: chore
tags: ["api-review", "typescript", "sdk"]
touches: ["docs"]
created_at: "2026-07-16"
dependencies: ["01kwyst27"]
completed_at: 2026-07-26
---

# Evaluate public API of TypeScript SDK for professional conventions

## Objective

Review all public exports, types, and interfaces of the TypeScript SDK (`sdks/typescript/`) to ensure they follow professional API design conventions. Identify naming inconsistencies, unclear interfaces, missing or excessive options, poor defaults, and any patterns that would confuse or frustrate consumers.

## Tasks

- [x] Inventory all public exports (functions, classes, types, constants)
- [x] Check naming conventions: consistency, clarity, idiomatic TypeScript patterns
- [x] Review function signatures: parameter count, use of options objects, return types
- [x] Evaluate type definitions: are they precise, reusable, and well-structured?
- [x] Check error handling: are errors typed, descriptive, and recoverable?
- [x] Review default values and configuration: sensible defaults, minimal required config
- [x] Assess API surface area: is anything exposed that should be internal?
- [x] Check documentation: JSDoc coverage on public APIs
- [x] Create a summary of findings with recommended changes

## Findings

Full report: [`docs/internal/api-reviews/2026-07-26-ts-sdk.md`](../docs/internal/api-reviews/2026-07-26-ts-sdk.md).

34 deduplicated findings (High: 6, Medium: 17, Low: 11) across six dimensions.
High-severity items: (H1) participant identity modeled by four overlapping types
with `meta` vs `attributes` drift; (H2) `messagesFrom$`/`events$(filter)`
subscription leak; (H3) public `Observable.set` exposes internal state to
external mutation; (H4) `connect()` has no timeout / concurrency guard;
(H5) unguarded inbound `JSON.parse`; (H6) `MAX_WS_MESSAGE_SIZE` defined but never
enforced.

## Acceptance Criteria

- All public exports have been catalogued and reviewed
- A written summary of issues and recommendations exists
- Each issue is categorized by severity (critical, improvement, nit)
