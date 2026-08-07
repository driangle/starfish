---
id: "76524"
title: "Python SDK: data-save conflict handling is dead code (wrong error code and details field)"
status: completed
dependencies: []
tags: ["bug"]
touches: ["sdk/python"]
sync_source: github
external_id: "2"
phase: critical-feedback
completed_at: 2026-08-02
---

## Summary

The Python SDK's optimistic-concurrency conflict path never fires. It checks the wrong error code and reads the wrong details field, so `ConflictError` is effectively unreachable against a spec-conformant server.

## Evidence

Spec — `protocol/spec/starfish-v0.1.md`:
- Line 1840: error code is `"data.conflict"`.
- Lines 1848-1849 / §12.2: retry context is at `details.actualVersion` and `details.currentData`, where `details` is a **sibling** of `error` (not nested inside it).
- Line 2637: error table confirms `data.conflict`.

Python — `sdks/python/starfish/data.py:108-113`:
```python
if resp_payload.get("status") == "error":
    err = resp_payload.get("error", {})
    if err.get("code") == "conflict":                                   # (1) wrong code
        current_version = (err.get("details") or {}).get("currentVersion", 0)  # (2) wrong location + (3) wrong field
        raise ConflictError(err.get("message", "Version conflict"), current_version)
    raise RuntimeError(f"Data save error: {err.get('message', 'Unknown error')}")
```

Three mismatches:
1. Compares against `"conflict"` — will never equal the spec's `"data.conflict"`.
2. Reads `details` from *inside* `error`; the spec places `details` as a sibling of `error`.
3. Reads `currentVersion`; the spec field is `actualVersion`.

Net effect: a real conflict falls through to a bare `RuntimeError` instead of the structured `ConflictError`, and `current_version` would be `0` even if the branch were reached.

## Impact

Optimistic-concurrency retry is unusable from Python. No test exercises the conflict path, so it went unnoticed. (For comparison, TS surfaces a structured `StarfishError` via the connection layer.)

## Suggested fix

- Match `err.get("code") == "data.conflict"`.
- Read `details` as a sibling of `error` in the payload, and use `actualVersion` / `currentData`.
- Add a Python SDK unit test that simulates a `data.conflict` response and asserts `ConflictError` with the correct version.

---
Source: https://github.com/driangle/starfish/issues/2
