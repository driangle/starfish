---
id: "76509"
title: "Add WebTransport (HTTP/3 / QUIC) as a first-class server transport"
status: pending
dependencies: []
tags: []
touches: ["protocol"]
sync_source: github
external_id: "17"
phase: mvp-follow-up
---

## Problem

The `delivery` QoS options (`reliability: "unreliable" | "latest"`, `ordering: "unordered"` — §5, §16) are only physically realizable over WebRTC. A single WebSocket is one ordered, reliable, head-of-line-blocked stream, so the server **cannot** honor "unreliable" or "unordered" delivery on it — those hints are silently downgraded to reliable/ordered on the WS path.

That leaves WebRTC as the only way to get low-latency lossy delivery, and WebRTC in Starfish is **P2P mesh**, which:

- does not scale past a handful of peers;
- requires STUN/TURN and NAT traversal (the spec examples only show STUN) — **venue, gallery, museum, and corporate networks routinely block P2P**, which is precisely the "installation" use case Starfish targets;
- is invalidated on every reconnect (§3.3).

## Proposal

Add **WebTransport (HTTP/3 over QUIC)** as a first-class, server-routed transport alongside WebSocket and RTC. WebTransport provides multiplexed reliable streams **plus unreliable datagrams** over a single connection to the server, with built-in flow control, no NAT traversal, and no per-peer fan-out cost. It makes the §16 delivery matrix actually enforceable server-side for clients that can't or shouldn't do P2P.

Sketch:

- Make transport a negotiated set advertised in `server.welcome`, e.g. `transports: ["webtransport", "ws"]`, RTC remaining the P2P option.
- `preferTransport` / `delivery` resolve against the negotiated set; unreliable/unordered/latest become real on the server path via QUIC datagrams.
- The envelope is transport-neutral already (§30.1), so the model is unchanged; this is an additive transport binding (likely a `v` bump on the wire is acceptable — nothing is released).
- WebTransport is **optional** in negotiation: a client that does not advertise it (unsupported runtime, or it declines) must still connect over `ws`/RTC. Servers must not require WebTransport, so clients can degrade gracefully. The per-SDK client-side fallback behavior is tracked in `01kz1r77e` (TS), `01kz1r77f` (Python), and `01kz1r8cw` (Go).

## Why now

WebTransport is the natural "WebSocket++" for this domain and is supported in Chromium and Firefox. It is the single biggest alignment-with-industry move available and removes the structural dependency on P2P mesh for low-latency delivery.

## Related

- Flow-control/backpressure (#4) — QUIC gives this for free on this path.
- Binary encoding (#11) — datagram framing pairs naturally with a compact binary encoding.

---
Source: https://github.com/driangle/starfish/issues/17
