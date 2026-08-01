---
id: "76525"
title: "Cross-SDK drift: session.join `create` default differs (Go omits it; TS/Python default true)"
status: pending
dependencies: []
tags: ["bug"]
sync_source: github
external_id: "1"
phase: critical-feedback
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

---
Source: https://github.com/driangle/starfish/issues/1
