---
id: "01kz68fje"
title: "Add missing data.invalid_subscription error code to TypeScript and Python SDKs"
status: completed
priority: high
phase: critical-feedback
dependencies: []
tags: ["bug"]
touches: ["sdk/typescript", "sdk/python", "protocol", "tooling"]
created_at: 2026-08-04
completed_at: 2026-08-04
---

# Add missing data.invalid_subscription error code to TypeScript and Python SDKs

## Objective

Close a cross-SDK drift found while authoring the normative protocol schema
([01kz0gdtb](01kz0gdtb-author-normative-json-schema-for-the-starfish-wire.md)).
Spec §20.2 defines **27** `ServerErrorCode` values, including
`data.invalid_subscription` ("Subscribe request names neither keys nor prefixes,
or an invalid key/prefix"). The Go and Swift SDKs have it; the **TypeScript and
Python SDKs are missing it** (they enumerate only 26 codes). The schema now
enumerates the spec-correct 27; the SDKs must match.

## Tasks

- [x] Add `data.invalid_subscription` to the TypeScript `ServerErrorCode` union
      (`sdks/typescript/src/types.ts`) in the spec's §20.2 ordering (after
      `data.conflict`).
- [x] Add `data.invalid_subscription` to the Python error-code definition
      (`sdks/python/starfish/types.py`).
- [x] Confirm Go (`sdks/golang/starfish/errors.go`) and Swift
      (`StarfishError.swift`) already carry it — Swift enumerates all 27; Go keeps
      only a 6-constant convenience subset (code is a plain string), and it
      includes `data.invalid_subscription`.
- [x] Run each SDK's checks — TS `tsc --noEmit` + `vitest run` (380 tests) and
      Python `ruff` + `pytest` (287 tests) all pass with the added code.
- [x] **Regression guard added:** `protocol/schema/check-error-codes.mjs`
      (`make check-error-codes`, in `check` + the CI `conformance` job) asserts
      TS/Python/Swift enumerate exactly the schema's canonical 27 — so this drift
      cannot silently reappear. Verified it goes red when the code is removed.

## Acceptance Criteria

- ✅ All five SDKs enumerate the same 27 `ServerErrorCode` values as spec §20.2
  (Go/JVM model the code as an open string by design; the guard treats Go as a
  validated subset and exempts JVM).
- ✅ TypeScript and Python builds/tests pass with the added code.
