---
id: "76522"
title: "Add a flow-control / backpressure signal to the data plane"
status: pending
dependencies: ["76518"]
tags: ["enhancement"]
touches: ["protocol"]
sync_source: github
external_id: "4"
phase: critical-feedback
---

## Summary

Starfish has no flow control, congestion control, or backpressure mechanism. A slow subscriber or an overloaded server has no way to signal "slow down," yet the protocol's stated job includes 60 fps cursors, sensor streams, and media (§2.1).

## Current state

- Every `delivery` field is explicitly *a hint, not a guarantee* (§5, "Implementations SHOULD honor them on a best-effort basis").
- The only rate limiting is presence throttling — a fixed ≤1 broadcast per client per 50 ms / 20 Hz (§11.3) — and `reliability: "latest"` coalescing (§5.1).
- Static payload/size caps exist (§27), but there is no dynamic, per-connection window or drop policy. When a WebSocket send buffer backs up, the spec is silent on what happens — the implication is unbounded buffering until something fails.

## Lesson from WiFi / Ethernet

Both link layers have explicit backpressure. Ethernet has PAUSE frames (802.3x) and priority flow control; WiFi throttles implicitly through medium contention and block-ack windows. A lossy-medium protocol earns its reliability partly through a way to say "hold off."

## Proposed direction

- Introduce a congestion/backpressure control frame (e.g. a `heartbeat`- or `ack`-adjacent resource) letting a receiver — or the server on a client's behalf — advertise a credit/window or emit a PAUSE/RESUME signal.
- Define the **drop policy** once a window is exceeded (which lanes/priorities are shed first, and how this interacts with `ttl`).
- Keep it opt-in so the zero-config path is unchanged.

## Scope

Spec change touching §5 (Delivery Options) and §11 (Presence throttling as a special case), plus SDK/server send-path enforcement. Additive; no envelope change required if implemented as a new resource/method.

---
Source: https://github.com/driangle/starfish/issues/4
