---
id: "01ky9yveh"
title: "Servers: relay rtc.connected / rtc.disconnected signaling events to the target peer"
status: completed
priority: medium
effort: small
phase: mvp
dependencies: []
tags: ["server", "webrtc", "rtc", "bug"]
touches: ["server/golang", "server/typescript"]
created_at: 2026-07-24
completed_at: 2026-07-25
---

# Servers: relay rtc.connected / rtc.disconnected signaling events to the target peer

## Objective

The protocol defines `rtc.connected` (§14.5) and `rtc.disconnected` (§14.6) as
peer-routed `rtc` events — same envelope shape as `rtc.offer` / `rtc.answer` /
`rtc.ice`, with a `to` header naming the target peer. The TypeScript SDK both
**emits** them (`disconnectRTC()` sends `disconnected`; the ICE-failed path sends
`disconnected`; a freshly connected pc sends `connected`) and **handles** inbound
ones (`handleConnected` / `handleDisconnected` in `rtc-signaling.ts`).

But the Go server's router (`servers/golang/starfish/handler.go`) only registers
`rtc.connect`, `rtc.offer`, `rtc.answer`, and `rtc.ice`. Both `rtc.connected` and
`rtc.disconnected` fall through to the `unknown resource.method` log and are
dropped. Consequence: when a peer calls `disconnectRTC()` (or its peer connection
fails), the **remote** peer is never notified at the app layer — it only discovers
the teardown via a slow ICE timeout. So `rtcPeers$` updates and media `streamended`
events lag badly on the far side. (Discovered while writing the realtime-media
example `01ky9ne6g`, which had to drive teardown from the receiver to get a prompt
`streamended`.)

The likely-identical gap exists in the TypeScript server (`01kx5xcmj`, "TS Server:
WebRTC relay") and should be fixed there too.

## Tasks

- [x] Go server: route `rtc.connected` and `rtc.disconnected` through the existing
      `relayRTC` forwarder (register `rtc.connected` / `rtc.disconnected` in
      `handler.go`, alongside `rtc.connect/offer/answer/ice`).
- [x] TypeScript server: verify the same routing gap and add the relay if missing.
- [x] Confirm the relayed frame carries `from = sender` and `to = target` and only
      forwards within the same session (reuse `relayRTC`'s session/target checks).
- [x] Add an integration test: peer A `disconnectRTC(B)` (or an ICE failure) →
      peer B observes its `rtcPeers$` entry drop (and any inbound media
      `streamended`) promptly, without waiting for an ICE timeout.

## Acceptance Criteria

- `rtc.connected` and `rtc.disconnected` are relayed to the target peer by both the
  Go and TypeScript servers, matching §14.5 / §14.6.
- A peer that calls `disconnectRTC()` causes the remote peer to see the RTC peer
  removed (and `streamended` for any inbound media) promptly, verified by a test.
- No change to the frame envelope; only additive routing.
- `taskmd validate` passes.
