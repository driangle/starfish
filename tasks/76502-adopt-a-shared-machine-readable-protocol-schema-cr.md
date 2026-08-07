---
id: "76502"
title: "Canonical machine-readable protocol schema: cross-SDK conformance vectors + codegen"
status: completed
dependencies: ["76501", "76505", "76523", "76524", "76525"]
tags: ["enhancement"]
touches: ["docs"]
phase: critical-feedback
completed_at: 2026-08-02
---

## Decision (2026-08-02)

Evaluated the two options in the request — (A) a canonical machine-readable schema,
(B) a canonical set of integration tests. **Chosen: the conformance-vector slice of
Option A, with codegen deferred**, complemented by the existing behavioral matrix.
Rationale: conformance vectors catch the *structural* drift class (extra/missing
fields, casing, envelope shape — e.g. 76501) that live-server behavioral tests
structurally cannot, at far lower cost than 5-language codegen; the *behavioral*
class (76524, 76525) is already largely covered by the existing 5×3 matrix.

Full write-up: [`docs/internal/decisions/2026-08-02-canonical-schema-vs-conformance-tests.md`](../docs/internal/decisions/2026-08-02-canonical-schema-vs-conformance-tests.md).

Split into implementation subtasks:
- `01kz0gdtb` — Author normative JSON Schema (A1; closes 76505 by pinning `v:1`).
- `01kz0gdyd` — Language-neutral conformance-vector corpus (A2).
- `01kz0ge2y` — Per-SDK round-trip tests + wire into `make check`/CI (A3-lite).
- `01kz0genj` — Close the Swift SDK integration-test gap in CI (behavioral matrix).

Codegen (original suggested-approach step 4) is explicitly **out of scope** for now —
revisit only when the type layer grows or a fourth implementation makes hand-mirroring
painful. This task is completed as the evaluation deliverable; the work continues in
the subtasks above.

## Summary

Five hand-written SDKs (TS, Go, Python, Swift, JVM) and three servers all track a **prose** spec (`protocol/spec/starfish-v0.1.md`) with **no shared machine-readable schema**, **no shared conformance vectors**, and **no codegen**. This is the root cause behind the cross-SDK drift bugs (`session.join` `create` default, Python conflict handling, dropped `op`/`updatedBy`, non-spec `transport` field) — each is a silent per-language divergence the current test setup cannot catch.

The integration matrix (5 SDKs × 3 servers) tests each SDK against *servers*, but never compares SDKs' exact wire output against a canonical reference, so envelope/default/field drift slips through. With a "breaking changes are fine" mandate, a single source of truth is the only thing that keeps the implementations from silently diverging.

> **Merged task.** This consolidates two duplicate GitHub issues that described the same initiative from different angles:
> - [#24](https://github.com/driangle/starfish/issues/24) — shared schema + conformance vectors (drift-prevention framing)
> - [#10](https://github.com/driangle/starfish/issues/10) — canonical schema + codegen SDK types (Matter-comparison framing)
>
> Kept as a single **local** task (no `sync_source`) so a future GitHub sync won't split it back into two or overwrite the merged body.

## Evidence

- `protocol/schema/` contains only `.gitkeep` — it is empty, yet `README.md` advertises `protocol/` as "Protocol specification **and message schema**." The advertised schema does not exist.
- The wire contract lives only in prose (`protocol/spec/starfish-v0.1.md`) and in hand-written TypeScript (`sdks/typescript/src/types.ts`).
- The types are already drifting: the spec's envelope shows `v?: 2` while the SDK pins `v?: 1` (see task 76505); `ServerErrorCode` (~30 codes) is mirrored by hand; RTC/media types only exist in the TS SDK.
- The drift bugs already filed would each be caught by a shared fixture that pins the exact bytes of every message type:
  - `session.join` default (76525), Python conflict handling (76524), dropped `op`/`updatedBy` (76523), non-spec `transport` field (76501).

## Suggested approach

1. Add a machine-readable schema to `protocol/schema/` (JSON Schema per message type, or a single IDL). Make it the normative source the prose spec references. Promote the canonical envelope, the `resource`/`method` vocabulary (§4.3), `DeliveryOptions` (§5), and the `ServerErrorCode` set (§20) into it.
2. Add a language-neutral **conformance-vector fixture** (e.g. `protocol/schema/vectors/*.json`): for each message type, a canonical payload + its exact serialized form.
3. Add a per-SDK test that round-trips every vector (encode matches byte-for-byte; decode reproduces the struct). Wire it into `make check`.
4. **Generate** the per-SDK envelope/type layer from the schema so it cannot drift by hand. Fix the `v?: 1` vs `v?: 2` inconsistency as part of establishing the single source (closes 76505).

This converts "5 implementations that happen to agree" into "5 implementations proven to agree," gives the README's "message schema" claim something real to point at, and adopts the schema rigor of a Matter-style contract without its certification bureaucracy.

## Related

- Root-cause fix for the drift bugs: 76501, 76523, 76524, 76525 — each should reference this task.
- Subsumes the standalone `v?: 2` spec defect: 76505.
- Gives 76499's "message schema" README claim something real to point at.

---
Sources: https://github.com/driangle/starfish/issues/24, https://github.com/driangle/starfish/issues/10
