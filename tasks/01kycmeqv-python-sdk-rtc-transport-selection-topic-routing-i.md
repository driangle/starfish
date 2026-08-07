---
id: "01kycmeqv"
title: "Python SDK RTC: transport selection, topic routing & integration tests"
status: completed
priority: medium
effort: medium
parent: "01ky76h53"
phase: mvp
dependencies: ["01kycmekr"]
tags: ["sdk", "python", "webrtc", "rtc"]
touches: ["sdk/python"]
created_at: 2026-07-25
completed_at: 2026-07-25
---

# Python SDK RTC: transport selection, topic routing & integration tests

## Objective

Complete the Python RTC data-plane by wiring RTC into the messaging/topic layer
and verifying end-to-end. Implement transport selection (`preferTransport`) and
RTC topic routing with subscription-map (`topic/peers`) validation matching the
TS SDK, then add integration tests (Python SDK ↔ servers) for RTC connect and
data-channel messaging and get the full lint/type/test suite green. Builds on the
peer-connection slice (`01kycmekr`).

## Tasks

- [x] Implement transport selection (`preferTransport`) choosing WebSocket vs RTC,
      matching the TS SDK behavior.
- [x] Implement RTC topic routing with subscription-map (`topic/peers`)
      validation, matching the TS SDK.
- [x] Integration tests (Python SDK ↔ servers) for RTC connect and control/stream/
      state data-channel messaging.
- [x] Run the Python SDK lint/type/test suite green.

## Acceptance Criteria

- Transport selection and RTC topic routing match the TS SDK behavior.
- Python peers can establish RTC connections via WebSocket signaling and exchange
  data-channel messages against the servers (integration tests pass).
- Full Python SDK lint/type/test suite is green; `taskmd validate` passes.
