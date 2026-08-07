---
id: "76515"
title: "Separate the logical data model from the wire encoding (add a compact binary encoding)"
status: pending
dependencies: ["76502"]
tags: []
touches: ["protocol"]
sync_source: github
external_id: "11"
phase: mvp-follow-up
---

## Context

Drawn from **Matter's TLV** approach: the logical data model is fixed, but the wire encoding is compact binary (Tag-Length-Value) with a defined, lossless mapping to/from a JSON representation for debugging. Same model, two encodings.

## Current state

- Starfish is "JSON-first, binary deferred" (§28), offering only a `binary-ref` URL workaround for binary payloads.
- The RTC `starfish.stream` lane (§15) exists specifically for 60fps pose/cursor/sensor data — exactly where JSON's per-frame overhead hurts most.

## Proposal

- Treat "binary" not as a future replacement for JSON, but as a second encoding of one abstract model (depends on / pairs well with the canonical schema work).
- Keep JSON as the debuggable, browser-default encoding.
- Add a compact binary encoding for the high-frequency `stream` / `latest` lanes (§5, §15), with a lossless JSON⇄binary mapping.

## Notes

This is a better answer than `binary-ref` for the streams Starfish is actually optimizing for. Keep small/efficient framing as the goal — the low-power radio machinery from Thread does not apply here.

---
Source: https://github.com/driangle/starfish/issues/11
