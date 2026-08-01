---
id: "01kyz1jz7"
title: "Tighten access control and reactive surface in Swift SDK"
status: pending
priority: high
phase: mvp
dependencies: ["01kxnr7rk"]
tags: ["swift", "sdk", "api", "swift-api-review"]
created_at: 2026-08-01
---

# Tighten access control and reactive surface in Swift SDK

## Objective

Shrink the Swift SDK's public surface to what consumers should actually touch,
resolving the access-control findings from the API review
(`docs/internal/api-reviews/2026-08-01-swift-sdk.md`): **I1, I2, N1, N2**. Today
an internal transport class and writable reactive primitives are `public`, and
several exports are dead.

## Tasks

- [ ] **I1** Make `Connection` and its members `internal` (`Connection.swift:7`).
      No public API returns or accepts it — it is a pure implementation detail.
      Keep `WebSocketTransport` / `URLSessionWebSocketTransport` public (the
      legitimate `webSocketFactory` injection seam)
- [ ] **I2** Give the reactive primitives a read-only public view (mirror the TS
      SDK's `ReadonlyObservable`, `typescript/src/index.ts:49`): return a
      value+`subscribe`/`stream` protocol (or a plain `AsyncStream`) from public
      accessors — `Pool.members$`/`matched$`/`proposals$`/`claimRejected$`
      (`Pool.swift:10-13`) and `Presence.presence$` (`Presence.swift:9`) — and
      keep `Observable.set` / `EventStream.emit` (`Emitter.swift:27,75`) internal
- [ ] **N1** Delete the unused public `StarfishFrameError` (`StarfishError.swift:93`),
      or route error decoding (`PendingRequests.swift:52-64`) through it
- [ ] **N2** Remove the never-thrown `ErrorCode` cases `noWebSocket`, `notInPool`,
      `poolModeNotAllowed` (`StarfishError.swift:45-47`)
- [ ] Run the SDK verification suite (`swift build`, `swift test`)

## Acceptance Criteria

- `Connection` is no longer part of the public API; the SDK still builds/tests
- Public reactive accessors cannot mutate SDK state (no public `set`/`emit`)
- No dead public exports (`StarfishFrameError`) or unused error codes remain
- `swift build` and `swift test` pass
