---
id: "01kz1q5bq"
title: "Shared data CRDT value type (opt-in)"
status: pending
priority: medium
effort: large
phase: mvp-follow-up
dependencies: ["76504"]
tags: ["protocol", "data", "crdt"]
touches: ["protocol"]
created_at: 2026-08-02
---

# Shared data CRDT value type (opt-in)

## Objective

Add an **optional, per-key CRDT-backed value type** to shared data (§12) for the
one or two cases where last-write-wins visibly breaks: shared text and a shared
list/map with stable element ids. This is the deferred half of GitHub issue #22;
the per-key subscription half landed in task 76504.

The project deliberately is "a protocol, not a CRDT library" (see
`docs/internal/competing-software/yjs-automerge.md`). This value type is a
**per-key opt-in**, not the default data model.

## Design direction (opaque relay)

Recommended approach that respects the boundary:

- A key is either a plain (LWW / structured-op) key or a CRDT key, fixed at first
  write. Mixing ops errors (`data.type_mismatch`).
- CRDT keys carry **commutative update deltas** (e.g. base64) via a `crdt.update`
  op. The server **stores and forwards** deltas and snapshots on `get`; it never
  merges or understands the merge algorithm.
- Interop via a named `crdtType` (e.g. `text` / `list` / `map`, or a library tag
  such as `yjs` / `automerge`) that clients agree on.
- No `expectedVersion` and no `data.conflict` on CRDT keys; `version` still
  increments for ordering/debugging.
- `get` returns the current snapshot so newcomers converge; an optional
  `stateVector` may support incremental catch-up as a later optimization.

## Tasks

- [ ] Finalize the design (validate opaque-relay vs. structured server-side CRDT;
      recommendation is opaque-relay per the boundary)
- [ ] Spec §12: add the CRDT value type, `crdt.update` op, `crdtType`, snapshot
      `get`, and the `data.type_mismatch` error code
- [ ] Note CRDT-key exclusions in §12.2 Conflict Resolution (no `expectedVersion`)
- [ ] Create per-project implementation follow-up tasks (servers, client SDKs,
      tests) once the spec lands

## Acceptance Criteria

- Spec documents the opt-in CRDT value type with an unambiguous wire contract for
  `save` (`crdt.update`), `get` (snapshot), and `data/changed` (delta).
- The design keeps the server free of merge logic (store-and-forward), consistent
  with the "protocol, not a CRDT library" non-goal.
- `data.type_mismatch` (and any other new codes) are added to §20.2.
- Follow-up implementation tasks exist and depend on the spec change.

---
Source: https://github.com/driangle/starfish/issues/22 (CRDT half; subscription
half completed in task 76504)
