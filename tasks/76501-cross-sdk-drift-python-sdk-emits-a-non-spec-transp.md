---
id: "76501"
title: "Cross-SDK drift: Python SDK emits a non-spec `transport` header field"
status: completed
dependencies: []
tags: ["bug"]
touches: ["sdk/python", "sdk/swift", "sdk/typescript"]
sync_source: github
external_id: "25"
phase: critical-feedback
completed_at: 2026-08-01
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

## Resolution

`transport` is now a purely local, receive-time annotation in every client SDK and
is never serialized onto the wire (spec §4.9). The receiver-side §17 validation is
now actually functional in all three client SDKs (it was previously dead in Python
and TS because nothing tagged inbound RTC frames).

- **Python**: removed `transport` from `_header_to_dict`/`_header_from_dict`
  (`types.py`); kept it as an in-memory field on `StarfishHeader`; tag inbound RTC
  frames at `rtc_peer_connection.setup_data_channel`.
- **Swift**: removed `transport` from `StarfishHeader.CodingKeys` (`Types.swift`).
  The original report missed that Swift had the *same* wire drift; its receive-time
  tagging (`RTCPeerConnection.swift`) already worked and is unchanged.
- **TypeScript**: added a typed optional `transport?: "ws" | "rtc"` to the
  `StarfishHeader` interface (local-only; undefined on outbound → omitted by
  `JSON.stringify`); tag inbound RTC frames in `rtc-peer-connection.ts`; removed the
  `as any` casts in `topics.ts`.
- **Go**: already had no `transport` field — unchanged.

Tests added for wire omission + inbound tagging in each SDK. All SDK checks pass
(Python ruff+pytest, TS tsc+eslint+prettier+vitest, Swift build+test).

---
Source: https://github.com/driangle/starfish/issues/25
