---
id: "01kz1r77e"
title: "TypeScript SDK: add WebTransport to transport selection"
status: pending
priority: high
effort: medium
phase: mvp-follow-up
dependencies: ["76509"]
tags: ["sdk", "typescript", "webtransport"]
touches: ["sdk/typescript"]
created_at: 2026-08-02
---

# TypeScript SDK: add WebTransport to transport selection

## Objective

Fold the WebTransport transport (added server-side in #76509) into the TypeScript
SDK's existing transport-selection logic (`transport.ts`), which today only knows
about WebSocket and RTC (shipped in `01kx30x9d`). This is the reference SDK
implementation — the Python (`01kz1r77f`) and Go (`01kz1r8cw`) tasks mirror this
behavior.

## Tasks

- [ ] Read the negotiated transport set from `server.welcome`
      (e.g. `transports: ["webtransport", "ws"]`) and track which are available.
- [ ] Add a WebTransport connection/session binding to the transport layer
      (reliable streams + unreliable datagrams over a single connection).
- [ ] Extend transport selection to accept `preferTransport: "webtransport"` and
      resolve `preferTransport: "auto"` against the negotiated set.
- [ ] Make `delivery` QoS real on the server path: route `unreliable` / `unordered`
      / `latest` sends over WebTransport datagrams instead of silently downgrading
      to the reliable WS stream.
- [ ] Update `transport.unavailable` handling so it accounts for the negotiated set
      (e.g. requesting `webtransport` with `fallback: false` when the server didn't
      advertise it).
- [ ] Feature-detect the runtime `WebTransport` API; when it is unavailable
      (older browser / non-browser runtime), degrade gracefully to WebSocket or
      RTC rather than throwing on connect. Same when the server does not advertise
      `webtransport`.
- [ ] Update unit tests for transport selection to cover all `preferTransport`
      modes including `webtransport` and the negotiated-set resolution.

## Acceptance Criteria

- The SDK reads the negotiated transport set from `server.welcome` and can open a
  WebTransport session when the server advertises it.
- `preferTransport: "webtransport"` sends over WebTransport when available and
  respects `fallback` when it is not.
- `preferTransport: "auto"` routes `unreliable` / `unordered` / `latest` delivery
  over WebTransport datagrams on the server path (no silent downgrade to reliable).
- When WebTransport is unsupported by the runtime or unadvertised by the server,
  the client connects successfully by falling back to WebSocket (or RTC) without
  raising an error, except when the caller explicitly set
  `preferTransport: "webtransport"` with `fallback: false`.
- Behavior stays consistent with the WS/RTC selection rules already shipped in
  `01kx30x9d`; unit tests are green and `taskmd validate` passes.
