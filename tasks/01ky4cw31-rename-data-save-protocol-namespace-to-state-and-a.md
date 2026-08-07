---
title: "Rename 'data'/'save' protocol namespace to 'state' and align presence verbs"
id: "01ky4cw31"
phase: mvp
status: completed
priority: medium
type: feature
tags: ["protocol", "naming", "breaking-change"]
touches: ["protocol", "server/typescript", "server/python", "server/golang", "sdk/typescript", "sdk/python", "sdk/golang", "sdk/swift", "sdk/jvm", "adapters", "docs"]
created_at: "2026-07-22"
completed_at: 2026-08-05
---

# Rename 'data'/'save' protocol namespace to 'state' and align presence verbs

## Objective

Presence and the durable data store are two flavors of the same idea — shared session state — but their names come from different metaphors, so they don't read as a pair. `presence` (a "who's here" metaphor) sits in a different namespace from `data`/`save` (a generic "everything is data" word), even though presence is data too. The write verbs also diverge: `presence/set` vs `data/save`.

Rename the durable store's resource from `data` to `state` so the two mechanisms read as siblings on the same axis: `presence` (ephemeral, live, per-client, full-replace) vs `state` (durable, saved, keyed, versioned, partial-update). Align the write verb so both use `set` (`presence/set` + `state/set`).

This is a **breaking protocol change** and should ship as part of a protocol version bump (v0.2). The semantic separation between the two mechanisms is intentional and must be preserved — this is a naming/namespace change only, not a merge.

**Design decision context:** we deliberately keep the two mechanisms separate (matching Liveblocks `presence`/`storage`, Yjs `awareness`/docs). The problem being fixed is legibility of the pairing, not the separation itself. See related discussion — presence stays `presence`; only the counterpart is renamed to make the sibling relationship obvious.

## Tasks

- [x] Update the spec `protocol/spec/` (kept `starfish-v0.1.md`, updated in place): renamed resource `data` → `state`; methods `data/save` → `state/set`, `data/get` → `state/get`, subscribe/unsubscribe, event `data/changed` → `state/changed`, error codes `data.*` → `state.*`, value field `data` → `value`, `currentData` → `currentValue`, snapshot selector. Glossary ("Data store" → "State store"), all examples, and a v0.2 changelog/migration note added. Also updated `protocol/schema/` (vocabulary, error schema, samples, conformance vectors + `_build.mjs`) — `validate.mjs` passes.
- [x] Update SDK sugar in the spec: `starfish.state.set({...})` / `starfish.state.get({...})` with value field `value`.
- [x] TypeScript server: renamed `handler_data.ts`→`handler_state.ts`, `data_store.ts`→`state_store.ts`, subscription handler, method routing, `session.ts` field, errors/limits. 314 tests + build + lint green.
- [x] Python server: mirrored in `handler_state.py`, `state_store.py`, `session.py`, `errors.py`, `limits.py`, `join_snapshot.py`, handler map. 157 tests green.
- [x] Go server: mirrored in `state_store.go`, `state_store_ops.go`, `handler_state.go`, `session_state.go`, subscription handler, errors/limits. Full suite + 18 `TestState*` green.
- [x] TypeScript SDK: `state.ts` (`State`, `set()`/`get()`), `state-types.ts`, `state-subscriptions.ts`, `types.ts` (`SetOptions`/`StateResult`), `client.ts` (flat sugar removed → single `client.state` getter). 384 tests green.
- [x] Python SDK: mirrored in `state.py`, `client.py` (`state` property), `__init__.py`. 292 tests green.
- [x] Go SDK: mirrored in `state.go`, `client.go` (flat `Set`/`Get`/`SubscribeState`/`OnStateChanged`, since `client.State()` already returns `ConnectionState`). build/vet/test green.
- [x] Swift SDK: mirrored in `StateModule.swift`, `Types.swift`, `StarfishClient.swift` (`client.state`). 209 tests green.
- [x] JVM/Kotlin SDK (not in original list, but required for wire coherence): renamed `DataModule.kt`→`StateModule.kt`, `Session.kt`, `Options.kt`, `Json.kt`, `Enums.kt`, `Limits.kt`, `Snapshot.kt`, `StarfishClient.kt` (`client.state`). Build + ktlint + unit tests green.
- [x] Update all tests referencing `data`/`save` across servers and SDKs — done per project (unit tests renamed + green). Top-level `tests/integration/` renamed and run **live against the Go server: 18 files / 117 tests pass**.
- [x] Update docs (`docs/`), scenarios/examples, and adapters that reference `save`/`data`: 9 docs pages (VitePress build passes), TS/Python/Go examples (build/compile green), p5js + threejs adapters (122 tests), and all SDK/top-level READMEs. Unified the pre-existing `client.save` vs `client.data.save` doc drift to `client.state.set(...)`.
- [x] Migration/compat story documented: **hard break at v0.2, no transitional aliasing** (nothing released). Recorded in the spec's §29 Versioning changelog with the full old→new mapping; wire `version` integer stays `1`.

## Acceptance Criteria

- Spec defines the durable store under resource `state` with methods `state/set`, `state/get`, and event `state/changed`; no remaining references to `data/save` or `data/get` in the normative spec.
- Both write mechanisms use the `set` verb: `presence/set` and `state/set`.
- All servers (TypeScript, Python, Go) route the new method strings and pass their existing test suites (renamed).
- All SDKs (TypeScript, Python, Go, Swift) expose the renamed `state` API and pass integration tests against a server.
- The ephemeral-vs-durable semantic separation is unchanged (throttling, full-replace, versioning, partial ops all behave as before) — only names/namespaces changed.
- `taskmd validate` passes; docs and examples reference `state`/`set`, not `data`/`save`.
- Migration/compatibility decision is documented in the spec's changelog or a migration note.
