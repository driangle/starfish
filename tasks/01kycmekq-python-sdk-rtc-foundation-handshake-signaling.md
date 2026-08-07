---
id: "01kycmekq"
title: "Python SDK RTC: foundation, handshake & signaling"
status: completed
priority: medium
effort: medium
parent: "01ky76h53"
phase: mvp
dependencies: []
tags: ["sdk", "python", "webrtc", "rtc"]
touches: ["sdk/python"]
created_at: 2026-07-25
completed_at: 2026-07-25
---

# Python SDK RTC: foundation, handshake & signaling

## Objective

Lay the RTC foundation in the Python SDK (`sdks/python/`): add the `aiortc`
dependency, RTC config/options and types, wire the `rtc` capability into the
hello/welcome handshake, and implement the signaling message handlers. This is
the base slice that the peer-connection and transport-routing slices build on.
Mirror the TypeScript RTC types and signaling layer
(`sdks/typescript/src/rtc-types.ts`, `rtc-signaling.ts`) for API symmetry, per
`protocol/spec/starfish-v0.1.md` §13–17.

## Tasks

- [x] Add `aiortc` dependency to `pyproject.toml` and RTC config/options to the client.
- [x] Port the RTC type surface (options, peer state, peer info, peer entry)
      mirroring `sdks/typescript/src/rtc-types.ts`.
- [x] Advertise the `rtc` capability in the hello handshake; consume server ICE
      config from `welcome`.
- [x] Implement the `rtc` signaling handlers (connect/offer/answer/ice/connected/
      disconnected) mirroring `sdks/typescript/src/rtc-signaling.ts`.
- [x] Unit tests for the signaling handlers and handshake capability negotiation.

## Acceptance Criteria

- `aiortc` is declared as a dependency and RTC options are configurable on the client.
- The client advertises `rtc` in `hello` and reads ICE config from `welcome`.
- Signaling handlers dispatch connect/offer/answer/ice/connected/disconnected
  frames matching the TS SDK.
- Unit tests pass; `taskmd validate` passes.
