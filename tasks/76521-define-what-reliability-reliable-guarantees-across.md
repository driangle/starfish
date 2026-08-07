---
id: "76521"
title: "Define what `reliability: \"reliable\"` guarantees across a reconnect"
status: completed
dependencies: []
tags: ["enhancement"]
touches: ["protocol", "sdk/swift", "sdk/golang", "sdk/jvm", "sdk/typescript", "sdk/python"]
sync_source: github
external_id: "5"
phase: critical-feedback
completed_at: 2026-08-02
---

## Resolution

Resolved via **Option 2 (document the boundary)** — the MVP-critical slice:

- Spec: added §5.3 "Reliability Boundary (Reconnect)" stating `reliable` is
  connection-scoped with no sequence numbers / retransmission / replay window,
  and that resume (§3.3) restores identity+subscriptions but does not replay
  in-flight frames. Added a clarifying note to §19 that `requireAck` is an
  end-to-end signal, not a reliability mechanism.
- SDKs: corrected the `Reliability`/`DeliveryOptions` docstrings in all five
  SDKs (Swift, Go, JVM, TypeScript, Python) to state the connection-scoped
  boundary. Swift previously claimed "Guaranteed, retransmitted delivery,"
  which was inaccurate — no retransmission exists.

**Option 1 (build a transport-level replay/ARQ window so `reliable` survives a
reconnect)** was deferred to follow-up task `01kz1svcx`.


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
