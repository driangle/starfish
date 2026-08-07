---
id: "01kz0ge2y"
title: "Add per-SDK conformance round-trip tests and wire into make check"
status: completed
priority: high
parent: "76502"
phase: critical-feedback
dependencies: ["01kz0gdyd"]
tags: ["enhancement"]
touches: ["sdk/typescript", "sdk/golang", "sdk/python", "sdk/swift", "sdk/jvm", "tooling"]
created_at: 2026-08-02
completed_at: 2026-08-04
---

# Add per-SDK conformance round-trip tests and wire into make check

## Objective

Add a per-SDK test that round-trips every conformance vector — encode matches the
vector's serialized form byte-for-byte, decode reproduces the vector's struct — and
wire it into `make check` and CI. This is what turns the vectors into an enforced
guardrail across all five SDKs (and the three servers where practical). Step A3-lite
of the [76502 decision](../docs/internal/decisions/2026-08-02-canonical-schema-vs-conformance-tests.md);
**codegen remains deferred**.

## Tasks

- [x] TS, Go, Python, Swift, JVM: load `protocol/schema/vectors/*.json` and, for each, assert `encode(decoded) == encoded` and `decode(encoded) == decoded`. Done via each SDK's real frame encode/decode (Go `marshalFrame`/`unmarshalFrame`, Python `frame_to_dict`/`frame_from_dict`, Swift `encodeFrame`/`decodeFrame`, JVM `encodeFrame`/`decodeFrame`, TS `parseInboundFrame`+`JSON.stringify`).
- [x] Decide byte-exact vs. semantic-JSON-equality per language — chose **semantic parsed-JSON equality** (decided with user on the parent vector task): compare re-encoded output to the vector's `encoded` as parsed structures, so key order/whitespace aren't significant while field presence/casing/null-omission stay exact.
- [x] Add a `check-conformance` target (+ per-SDK `check-conformance-<sdk>`) and fold it into the `check` aggregate in the root `Makefile`.
- [x] Add the corresponding job(s) to `.github/workflows/ci.yml` — `conformance` (Linux: TS/Go/Python/JVM) + `conformance-swift` (macOS), gated on a new `conformance` path filter. **All five** SDKs run.
- [x] **Scope note (decided with user):** the round-trip operates at the **frame/envelope level** — the only uniform encode/decode surface across all 5 SDKs (payload is opaque everywhere). It guards the header wire contract (casing, null-omission, the `to` union, Swift `v`/`ts` renames, Python snake↔wire mapping). Verified it turns **red** on a reintroduced header-mapping drift (`replyTo`→`reply_to` casing → 11 response vectors fail). The four filed bugs 76501/76523/76524/76525 are **payload-typed / behavioral**, so they remain guarded by the behavioral integration matrix (per the 76502 decision doc's own classification), not by this frame-level suite.

## Acceptance Criteria

- ✅ Every SDK has a conformance round-trip test that consumes the shared vectors (40 vectors × 2 forms each).
- ✅ `make check` runs the conformance suite for all five SDKs and passes (`make check-conformance` exits 0).
- ✅ CI runs the conformance suite; a deliberately reintroduced **header-mapping** drift turns it red (demonstrated + reverted). *Caveat:* the four originally-filed bugs are payload/behavioral and out of frame-level scope by design (see scope note) — they stay on the behavioral matrix.
- ✅ No hand-duplicated "expected wire shape" remains as the primary guard — the shared `protocol/schema/vectors/` corpus is the single source; each SDK test only loads and round-trips it.
