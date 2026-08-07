---
id: "76505"
title: "Spec defect: envelope type declares `v?: 2` but the protocol version is `1`"
status: completed
dependencies: []
tags: []
touches: ["protocol"]
sync_source: github
external_id: "21"
phase: critical-feedback
completed_at: 2026-08-01
---

## Problem

The canonical envelope TypeScript type in §4 declares:

```typescript
type StarfishHeader = {
  v?: 2
  ...
}
```

but everywhere else the protocol version is `1`:

- §3.1 hello/welcome examples use `"v": 1`.
- §4.4: "The `v` field indicates the protocol version. It MUST be included in the hello/welcome handshake."
- §29: "Current version: `1`."

This looks like a leftover from the `v0.2 → v0.1` rollback (see `tasks/01ky0g29d-roll-back-protocol-from-v0-2-to-v0-1-*`). The `v?: 2` literal in the type contradicts every example and the versioning section, and would mislead an implementer generating types from the spec.

## Fix

- Change the type to `v?: 1` (or `v?: number` with prose fixing the current value at `1`) so the envelope type matches §3.1 / §4.4 / §29.
- While here, state the relationship between the **doc version** (`starfish-v0.1.md`) and the **wire version** (`v: 1`) explicitly — the two numbering schemes are currently easy to conflate.

## Type

Documentation / correctness defect (not a behavior change).

---
Source: https://github.com/driangle/starfish/issues/21
