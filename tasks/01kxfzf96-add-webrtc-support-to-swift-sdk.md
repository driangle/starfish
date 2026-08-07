---
id: "01kxfzf96"
title: "Add WebRTC support to Swift SDK"
status: completed
priority: medium
dependencies: []
tags: ["sdk", "swift", "webrtc"]
touches: ["sdk/swift"]
created_at: 2026-07-14
completed_at: 2026-07-25
---

# Add WebRTC support to Swift SDK

## Objective

Add the WebRTC **data plane** to the Swift SDK (`sdks/swift/`), mirroring the Go SDK's
architecture: peer connections, perfect-negotiation signaling, and standard data channels,
all behind pure-Swift protocol seams so the logic is testable without a real WebRTC stack.
The concrete backend is injected via a factory (`RTCOptions.factory`); the real
`stasel/WebRTC` adapter ships later as a separate opt-in product with the media task
(`01ky76geg`). No media/track API here — this is the foundation that unblocks it.

## Tasks

- [x] `RTCTypes.swift`: seam protocols (`PeerConnectionLike`/`DataChannelLike`), value
      types (`RTCPeerState`, `RTCPeerInfo`, `ICEServer`, `SessionDescription`,
      `ICECandidateInit`), `RTCOptions` (iceServers + factory), `PeerEntry`/`NegotiationState`.
- [x] `RTCManager.swift`: peer map, connect/disconnect/closeAll, send over data channels,
      peer accessors, `onPeersChange`, `RTCState` conformance.
- [x] `RTCSignaling.swift`: inbound offer/answer/ICE state machine with glare handling.
- [x] `RTCPeerConnection.swift`: peer-connection wiring, data-channel setup, signal emit.
- [x] Wire into `Connection` (capability + welcome ICE), `StarfishClient` (public RTC API,
      frame dispatch), and `Messaging`/`Topics` (transport routing).
- [x] Tests: fake backend, signaling/glare, manager lifecycle, two-peer integration exchange.
- [x] `swift build` and `swift test` green from `sdks/swift/`.

## Acceptance Criteria

- RTC enabled via `RTCOptions`; hello advertises `rtc: true` when enabled.
- Two peers connect and exchange a data-channel frame through the fake backend.
- Perfect-negotiation glare handled (polite rollback / impolite ignore).
- Transport selection routes eligible messages/topics over RTC, else WS.
- Core SDK takes no WebRTC dependency; `swift build` + `swift test` pass; `taskmd validate` passes.
