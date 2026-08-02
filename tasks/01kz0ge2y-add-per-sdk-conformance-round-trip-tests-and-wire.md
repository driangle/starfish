---
id: "01kz0ge2y"
title: "Add per-SDK conformance round-trip tests and wire into make check"
status: pending
priority: high
parent: "76502"
phase: critical-feedback
dependencies: ["01kz0gdyd"]
tags: ["enhancement"]
created_at: 2026-08-02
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

- [ ] TS, Go, Python, Swift, JVM: load `protocol/schema/vectors/*.json` and, for each, assert `encode(decoded) == encoded` and `decode(encoded) == decoded`.
- [ ] Decide byte-exact vs. semantic-JSON-equality per language (key order is not guaranteed by all JSON encoders) — prefer canonicalized comparison where byte-order isn't controllable, but keep field presence/casing/null-omission exact.
- [ ] Add a `conformance` (or `check-conformance`) target and fold it into the `check` aggregate in the root `Makefile`.
- [ ] Add the corresponding job(s) to `.github/workflows/ci.yml`, gated like the other per-project checks — and ensure **all five** SDKs run (Swift included).
- [ ] Confirm the suite fails if any of the four filed drift bugs (76501, 76523, 76524, 76525) is reintroduced.

## Acceptance Criteria

- Every SDK has a conformance round-trip test that consumes the shared vectors.
- `make check` runs the conformance suite for all five SDKs and passes.
- CI runs the conformance suite; a deliberately reintroduced drift bug turns it red.
- No hand-duplicated "expected wire shape" remains as the primary guard (the vectors are the single source).
