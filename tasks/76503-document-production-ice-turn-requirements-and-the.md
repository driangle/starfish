---
id: "76503"
title: "Document production ICE/TURN requirements and the mesh peer-count boundary (data plane)"
status: completed
dependencies: []
tags: []
touches: ["protocol"]
sync_source: github
external_id: "23"
phase: critical-feedback
completed_at: 2026-08-02
---

## Problem

The RTC sections (§13–§16) and the welcome examples advertise only a STUN server:

```json
"rtc": { "iceServers": [ { "urls": "stun:stun.l.google.com:19302" } ] }
```

Two production realities are under-documented for the **data plane** (the media RFC 0001 handles this candidly for media, but the data-channel path does not):

1. **TURN is required in the field.** Venue, gallery, museum, and corporate networks routinely block direct P2P; without a TURN relay, RTC data channels simply fail to establish and the client silently falls back to WS (losing the low-latency path). The spec should state that production deployments need TURN and that `iceServers` carries TURN credentials.
2. **Mesh has a hard peer-count boundary.** RTC data mesh caps out at a handful of peers (fan-out is per-peer). The spec should say so and give the SDK a documented soft cap + a "consider a server-routed transport at N peers" warning, mirroring the honesty the media RFC applies to media topics.

## Proposal

- Add a short "Production ICE/TURN" note to the RTC section: TURN is expected, credentials flow through `welcome.rtc.iceServers`, and behavior when no relay is reachable (fall back to WS).
- Document the mesh peer-count boundary for **data** channels and a recommended SDK warning threshold.

## Related

- Mesh→SFU scaling for media (#16) and server-loss/mesh fallback resilience (#15) — this issue is the narrower "document the data-plane P2P production requirements and limits" piece.
- Overlaps in spirit with the WebTransport proposal (#17), which sidesteps TURN entirely for the server-routed low-latency path.

---
Source: https://github.com/driangle/starfish/issues/23
