# Decision: Canonical Schema vs. Canonical Integration Tests for Cross-SDK Drift

_Task: `76502` · Decided: 2026-08-02 · Scope: how Starfish prevents silent wire-protocol drift across its 5 SDKs and 3 servers_

Internal-only decision record (excluded from the public docs build via
`srcExclude: ["internal/**"]`). Task 76502 asked to **evaluate two options** for
killing the cross-SDK drift bugs at the root — (A) a canonical machine-readable
schema, or (B) a canonical set of integration tests that verify the protocol —
rather than to implement A directly.

## Decision

Adopt **the conformance-vector slice of Option A**, not codegen, and keep the
existing behavioral matrix for semantics:

1. **A1 — Normative JSON Schema** in `protocol/schema/` (envelope, `resource`/`method`
   vocabulary, `DeliveryOptions`, the 26-code `ServerErrorCode` set). Makes the
   prose spec's contract machine-checkable and makes `protocol/README.md`'s
   "message schema" claim true.
2. **A2 — Language-neutral conformance vectors** (`protocol/schema/vectors/*.json`):
   for each message type, a canonical payload + its exact serialized form. A small
   per-SDK round-trip test (encode matches byte-for-byte; decode reproduces the
   struct) wired into `make check`.
3. **Keep the behavioral matrix** (`tests/integration/` + `scripts/run-sdk-integration-tests.sh`)
   for the semantic/interop drift class, and **close the Swift-in-CI gap**.
4. **Defer codegen (A3).** Revisit only when the type layer grows or a fourth
   implementation makes hand-mirroring genuinely painful.

## Why (the grounding)

- **One source of truth, and it's prose.** `protocol/spec/starfish-v0.1.md`
  (3,260 lines) is the only normative artifact. `protocol/schema/` is empty
  (`.gitkeep`) despite `protocol/README.md:9` advertising "message schema
  definitions" — the README claim is currently false.
- **8 hand-written implementations of one JSON-over-WebSocket contract** (5 SDKs +
  3 servers), each independently re-encoding the `{header, payload}` envelope,
  camelCase mapping, the `to: string | string[]` union, null-omission, and the
  error-code set. It is JSON-only in v0.1 (§28 defers binary).
- **Drift is already visible in the type layers**, not just historically: Go's
  `errors.go` names only **5 of 26** error codes (the rest pass through as bare
  strings); snake↔camel mapping is done 5 different ways; `op`/`updatedBy` landed
  in only 2 of 5 SDKs. The recent drift fixes were each verified by hand-authored,
  per-SDK tests applied to whatever subset of SDKs the author remembered (the spec
  `v:2→1` fix added *no* test at all).

## The decisive lens: the four filed bugs split into two classes

| Bug | Class | Schema + vectors | Behavioral integration tests |
|---|---|---|---|
| 76501 — Python emits non-spec `transport` field on wire | **Structural** (extra field) | ✅ encode vector byte-mismatch | ❌ server ignores unknown fields — invisible |
| 76523 — TS/Python drop `op`/`updatedBy` from events | **Structural** (missing field on decode) | ✅ decode vector asserts fields | ✅ if a test reads the fields |
| 76524 — Python conflict: wrong code + details (dead code) | **Behavioral** (error wiring) | ⚠️ shape only, not wiring | ✅ stale-version save → assert conflict |
| 76525 — `session.join` `create` default differs | **Behavioral** (default value) | ⚠️ only if default-args path is vectored | ✅ join-without-create → assert join-only |

**Key asymmetry.** Conformance vectors catch the *structural* class that
behavioral tests **structurally cannot** — 76501 is invisible to any live-server
test because the server ignores unknown fields. (Concretely: the conformance
suite's own `joinFrame` helper at `tests/integration/src/helpers/frames.ts:44`
*still* defaults `create: true`, contradicting the 76525 fix — hand-written
encodings drift even inside the test harness.) Meanwhile the *behavioral* class is
**already largely covered** by the existing 5×3 matrix, so Option B is mostly
"use what we already have, better."

## Options considered

**Option A — canonical schema** decomposes into three pieces with very different
economics:

- **A1 Schema** — makes the README true, anchors the prose. Moderate cost. *By
  itself prevents nothing* — needs something to validate against it.
- **A2 Vectors + round-trip tests** — catches the entire structural drift class.
  **Moderate cost, no toolchain, highest ROI.** Catches all four filed bugs.
- **A3 Codegen (5 languages)** — the expensive, brittle piece. The loose parts of
  this protocol (open `meta`, free-form `payload` Record, JVM scalar-wrapping, the
  `to` union, null-omission) are exactly where multi-language generators fight you,
  and the generated type layer is tiny (`sdks/typescript/src/types.ts` is 180
  lines). Premature toolchain — deferred.

**Option B — canonical integration tests** — brownfield; a raw-WebSocket protocol
conformance suite (`tests/integration/`) and a 5-SDK × 3-server matrix already
exist and are wired into CI. Making them "canonical" means one language-neutral
scenario set each SDK executes (instead of 5 independently-authored copies) +
closing the Swift-in-CI gap. Lower cost, incremental — **but cannot see wire-level
structural drift and does nothing to stop the type definitions themselves from
diverging.**

## Rationale for the decision

A canonical schema wins over canonical integration tests as the anti-drift
investment — but specifically its **conformance-vector slice, not its codegen
slice**, and it **complements rather than replaces** the behavioral matrix:

- Vectors close the *exact* gap the rich behavioral matrix leaves open
  (structural/serialization drift) and catch all four filed bugs, with no
  toolchain and a tiny per-SDK test.
- The behavioral class is already mostly covered; the marginal work there is
  consolidation + the Swift-in-CI fix, not new infrastructure.
- Deferring codegen follows the project's KISS / "measure before optimizing"
  principles: ~90% of the protection at ~20% of the cost, and the schema+vectors
  also unblock 76505 (pin `v:1`) and 76515 (binary encoding needs a schema anyway).

## Consequences / follow-up work

Task 76502 is split into implementation subtasks along this path (schema →
vectors → per-SDK round-trip tests → `make check`/CI wiring, plus the Swift-in-CI
fix). Codegen is explicitly out of scope for now. See the child tasks created
under 76502.
