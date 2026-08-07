---
id: "76525"
title: "Cross-SDK drift: session.join `create` default differs (Go omits it; TS/Python default true)"
status: completed
dependencies: []
tags: ["bug"]
touches: ["protocol", "sdk/typescript", "sdk/python", "sdk/swift", "sdk/golang", "docs"]
sync_source: github
external_id: "1"
phase: critical-feedback
completed_at: 2026-08-02
---

## Summary

The `create` default on `session.join` diverges between SDKs, so the *same* no-argument `join("room")` call behaves differently depending on client language.

## Evidence

- **TypeScript** — `sdks/typescript/src/session.ts:40` defaults `create` to `true`:
  ```ts
  const payload: Record<string, unknown> = {
    create: options?.create ?? true,
    ...
  };
  ```
- **Python** — `sdks/python/starfish/session.py` likewise defaults `create` to `true`.
- **Go** — `sdks/golang/starfish/session.go:45-66` only emits `create` when the caller explicitly set it; the zero value is `false`, so it is omitted entirely:
  ```go
  if opts.Create {
      payload["create"] = true
  }
  ```

## Impact

A no-option `join("room")` sends `create: true` from TS/Python but sends no `create` field from Go. If the server defaults a missing `create` to `false`, the Go client hits `session.not_found` where TS/Python auto-create the room. This is a behavioral difference, not cosmetic, and the cross-language integration matrix does not catch it (no SDK-to-SDK wire comparison; tests pass `create` explicitly).

## Suggested fix

Decide the canonical default in the spec (`protocol/spec/starfish-v0.1.md` §6.2) and make all SDKs agree. Either:
1. All SDKs send an explicit `create` default (matching TS/Python), **or**
2. Define the server-side default for a missing `create` and align TS/Python to omit it too.

Option 2 keeps the wire minimal but requires the spec to state the server default unambiguously.

## Root cause

Five hand-written SDKs track a prose spec with no shared machine-readable schema or conformance vectors, so per-language defaults drift silently. Consider a shared conformance-vector fixture to prevent this class of bug.

## Resolution

**Decision:** explicit opt-in. `create` defaults to `false`/omit across all SDKs;
a bare `join("room")` is join-only and yields `session.not_found` if the session
doesn't exist. Callers pass `create: true` for join-or-create. This matches the
spec's existing "creation is an explicit option on join" framing.

### session.join
- Spec `§6.2`: stated `create` defaults to `false` and that SDKs MUST NOT default
  it to `true`; marked the field-table default.
- SDKs aligned to omit `create` unless the caller sets it: **TypeScript**
  (`session.ts`), **Python** (`session.py`), **Swift** (`Session.swift`). Go and
  JVM already did this. Doc comments on `JoinOptions.create` updated in TS/Swift/Go.
- Unit tests: added omit-when-unset / send-when-set coverage in all five SDKs;
  updated the TS test that asserted the old `create: true` default.
- Integration tests: added `create: true` to session-establishing joins in
  **TypeScript** (61 joins / 7 files) and **Python** (59 joins / 9 files). Swift,
  Go, and JVM already passed `create: true` everywhere.
- Docs/READMEs: fixed the now-wrong "(default)"/`true` claims and bare-join
  quickstarts in `configuration.md`, `core-concepts.md` (×3 langs), `workflows.md`,
  and the Python/Swift READMEs.

### pool.enter (same-class follow-up)
Spec `§7.3` states an ad-hoc `pool/enter` with `create` false-or-omitted →
`pool.not_found`, so the same canonical default applies. Only **Python** diverged
(`pool.py` defaulted `create=True`); Go/TS/Swift already omitted it, JVM has no
pool client.
- Code: `PoolEnterOptions.create` → `bool | None = None`; sent only when set.
- Spec `§7.3`: added the parallel client-SDK "MUST NOT default to true" note.
- Unit tests: bare-enter now asserts `create` omitted; added send-when-set test.
- Docs/READMEs: fixed the Python `create=True (the default)` comment in
  `core-concepts.md`; aligned the ad-hoc pool-enter examples in the Python and TS
  READMEs to pass `create: true` (Swift/Go already did).

Verified: all five SDK unit suites + TS/Python integration typecheck/lint pass.
The shared conformance-vector fixture noted below is tracked separately as **76502**
(which this task blocks).

---
Source: https://github.com/driangle/starfish/issues/1
