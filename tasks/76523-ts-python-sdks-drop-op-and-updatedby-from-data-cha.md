---
id: "76523"
title: "TS & Python SDKs drop `op` and `updatedBy` from data-change events"
status: completed
dependencies: []
tags: ["bug"]
touches: ["sdk/typescript", "sdk/python"]
sync_source: github
external_id: "3"
phase: critical-feedback
completed_at: 2026-08-01
---

## Summary

The spec's data-change event (§12.4) carries `op` (which operation was applied) and `updatedBy` (who applied it). The Go SDK parses both; the TypeScript and Python SDKs discard them, so consumers in two of three SDKs cannot tell what changed or who changed it.

## Evidence

Spec — `protocol/spec/starfish-v0.1.md` §12.4: data-change event includes `op` and `updatedBy`.

- **Go (correct)** — `sdks/golang/starfish/data.go:159-164` parses both into `DataResult.Op` / `DataResult.From`.
- **TypeScript (drops fields)** — `sdks/typescript/src/data.ts:24-30`: `DataResult` has no `op` / `updatedBy` fields, so they are never surfaced.
- **Python (drops fields)** — `sdks/python/starfish/data.py:59-64`: `DataResult` likewise omits both.

## Impact

Any TS/Python consumer subscribing to shared-data changes cannot attribute a change to a peer or distinguish, say, a `counter.add` from a `replace`. This limits presence-of-edit UIs, conflict UX, and audit use cases — and is another silent cross-SDK divergence the integration matrix does not flag.

## Suggested fix

Add `op` and `updatedBy` (or `from`) to `DataResult` in both the TypeScript (`data.ts`) and Python (`data.py`) SDKs, parsed from the data-change event, matching the Go SDK. Add a test asserting both fields round-trip.

---
Source: https://github.com/driangle/starfish/issues/3
