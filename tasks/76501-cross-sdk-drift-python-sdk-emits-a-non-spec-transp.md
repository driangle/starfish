---
id: "76501"
title: "Cross-SDK drift: Python SDK emits a non-spec `transport` header field"
status: pending
dependencies: []
tags: ["bug"]
sync_source: github
external_id: "25"
phase: critical-feedback
---

## Summary

The Python SDK adds a `transport` field to the message header that no other SDK emits and that the spec does not define. The envelope header should be identical across all SDKs.

## Evidence

- Python — `sdks/python/starfish/types.py:98` declares a `transport` header field, serialized at `types.py:199-200`.
- The spec's canonical envelope (`protocol/spec/starfish-v0.1.md` §4) does not list `transport` among header fields, and §4.9 reserved-fields does not mention it.
- No other SDK (TS `types.ts`, Go `frame.go`) emits it.

## Impact

Extra undocumented wire field. Benign today (servers ignore unknown fields), but it is exactly the kind of silent divergence that a shared schema/conformance vector (#4) should reject. If `transport` is genuinely needed client-side, it belongs in an internal struct, not on the serialized header.

## Suggested fix

Remove `transport` from the serialized Python header (keep it as an internal-only attribute if the client needs it), or, if it is intended protocol behavior, add it to the spec §4 and to the other SDKs.

---
Source: https://github.com/driangle/starfish/issues/25
