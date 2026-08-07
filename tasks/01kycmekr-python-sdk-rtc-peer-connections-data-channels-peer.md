---
id: "01kycmekr"
title: "Python SDK RTC: peer connections, data channels & peer observables"
status: completed
priority: medium
effort: medium
parent: "01ky76h53"
phase: mvp
dependencies: ["01kycmekq"]
tags: ["sdk", "python", "webrtc", "rtc"]
touches: ["sdk/python"]
created_at: 2026-07-25
completed_at: 2026-07-25
---

# Python SDK RTC: peer connections, data channels & peer observables

## Objective

Build the RTC peer-connection lifecycle and data-plane on top of the foundation
slice (`01kycmekq`). Implement the `aiortc` peer connection lifecycle, the three
standard data channels (control/stream/state) with the spec's channel configs
and size limits, and expose peer-state / connected-peers observables consistent
with the TS SDK (`sdks/typescript/src/rtc-peer-connection.ts`, `rtc.ts`), per
`protocol/spec/starfish-v0.1.md` §13–17.

## Tasks

- [x] Implement the peer connection lifecycle (create/negotiate/close) using
      `aiortc`, mirroring `sdks/typescript/src/rtc-peer-connection.ts`.
- [x] Implement the control/stream/state data channels with the spec's channel
      configs and size limits (`CHANNEL_CONFIGS` / `CHANNEL_SIZE_LIMITS`).
- [x] Expose peer state / connected-peers observables consistent with the TS SDK.
- [x] Unit tests for peer lifecycle, data-channel setup, config/limits, and
      peer-state observables.

## Acceptance Criteria

- Peer connections negotiate and tear down correctly via the signaling layer.
- control/stream/state data channels work with correct configuration and size limits.
- Peer-state / connected-peers observables mirror the TS SDK surface.
- Unit tests pass; `taskmd validate` passes.
