---
id: "76521"
title: "Define what `reliability: \"reliable\"` guarantees across a reconnect"
status: pending
dependencies: []
tags: ["enhancement"]
sync_source: github
external_id: "5"
phase: critical-feedback
---

## Summary

`delivery.reliability: "reliable"` (§5.1) is the default, but the protocol defines no mechanism behind it. In practice it means "as reliable as the underlying TCP/WebSocket connection, and no more" — and that guarantee has a hole across a reconnect.

## Current state

- No sequence numbers, no retransmission buffer, no sliding window anywhere in the SDKs. Reliability is inherited from TCP/WebSocket ordering (Design Principles §30.2, "WebSocket provides correctness").
- `requireAck` (§19) is an **end-to-end application signal** (`ack/ack` / `ack/nack`) with no gap detection and no defined retransmission — it does not make delivery reliable, it only reports receipt.
- The moment resume (§3.3) engages, frames in flight during the disconnect are simply lost; nothing renumbers, detects the gap, or replays.

## Lesson from WiFi / Ethernet

802.11 ACKs every unicast frame and retransmits on loss; block-ack batches those acknowledgements efficiently. "Reliable" there is a *mechanism* (ARQ), not an assertion.

## Proposed direction

Pick one and state it explicitly in the spec:

1. **Add per-lane sequence numbers + a replay/ARQ window** so `reliable` survives a reconnect (the block-ack model), or
2. **Document the boundary**: state in §5 / §19 that reliability terminates at the connection boundary and reconnect (§3.3) may drop in-flight frames.

Either is acceptable; leaving the word `reliable` undefined across the one failure mode the protocol explicitly supports (resume) is not.

## Related

Option 1 pairs naturally with buffered delivery during the resume window (filed separately).

---
Source: https://github.com/driangle/starfish/issues/5
