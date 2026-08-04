---
id: "01kz68fje"
title: "Add missing data.invalid_subscription error code to TypeScript and Python SDKs"
status: pending
priority: high
phase: critical-feedback
dependencies: []
tags: ["bug"]
created_at: 2026-08-04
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

- [ ] Add `data.invalid_subscription` to the TypeScript `ServerErrorCode` union
      (`sdks/typescript/src/types.ts`) in the spec's §20.2 ordering (after
      `data.conflict`).
- [ ] Add `data.invalid_subscription` to the Python error-code definition
      (`sdks/python/starfish/types.py`).
- [ ] Confirm Go (`sdks/golang/starfish/errors.go`) and Swift
      (`StarfishError.swift`) already carry it (they do — no change expected).
- [ ] Run each SDK's checks (TS: `npm run check`/`lint`/`test`; Python: its test
      suite) to confirm the addition compiles and passes.

## Acceptance Criteria

- All five SDKs enumerate the same 27 `ServerErrorCode` values as spec §20.2.
- TypeScript and Python builds/tests pass with the added code.
