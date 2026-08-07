---
id: "01kz1r8cw"
title: "Go SDK: add WebTransport to transport selection"
status: pending
priority: medium
effort: medium
phase: mvp-follow-up
dependencies: ["76509"]
tags: ["sdk", "go", "webtransport"]
touches: ["sdk/golang"]
created_at: 2026-08-02
---

# Go SDK: add WebTransport to transport selection

## Objective

Fold the WebTransport transport (added server-side in #76509) into the Go SDK's
transport-selection logic, matching the TypeScript reference implementation
(`01kz1r77e`). Builds on the Go WebRTC data-plane work (`01ky76hzg`).

## Tasks

- [ ] Read the negotiated transport set from `server.welcome`
      (e.g. `transports: ["webtransport", "ws"]`) and track availability.
- [ ] Add a WebTransport client binding (reliable streams + unreliable datagrams
      over a single connection) using a suitable stack
      (e.g. `quic-go` / `webtransport-go`).
- [ ] Extend transport selection to accept `preferTransport: "webtransport"` and
      resolve `preferTransport: "auto"` against the negotiated set.
- [ ] Route `unreliable` / `unordered` / `latest` sends over WebTransport
      datagrams on the server path instead of downgrading to the reliable WS
      stream.
- [ ] Update `transport.unavailable` handling for the negotiated set and
      `fallback` semantics.
- [ ] Detect when the WebTransport/QUIC stack is unavailable (build constraint or
      environment unsupported); degrade gracefully to WebSocket or RTC rather than
      returning a connect error. Same when the server does not advertise
      `webtransport`.
- [ ] Add/extend unit + integration tests (Go SDK ↔ servers) covering
      `webtransport` selection and datagram delivery; keep the Go suite green.

## Acceptance Criteria

- Transport selection and delivery-QoS routing for WebTransport match the
  TypeScript SDK behavior (`01kz1r77e`).
- Go peers can open a WebTransport session when the server advertises it and
  exchange messages over reliable streams and unreliable datagrams
  (integration tests pass).
- When WebTransport is unavailable in the environment or unadvertised by the
  server, the client connects successfully by falling back to WebSocket (or RTC)
  without returning an error, except when the caller explicitly set
  `preferTransport: "webtransport"` with `fallback: false`.
- Full Go SDK build/lint/test suite is green; `taskmd validate` passes.
