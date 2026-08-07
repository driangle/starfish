---
id: "01kyz1jz7"
title: "Tighten access control and reactive surface in Swift SDK"
status: completed
priority: high
phase: mvp
dependencies: ["01kxnr7rk"]
tags: ["swift", "sdk", "api", "swift-api-review"]
touches: ["sdk/swift"]
created_at: 2026-08-01
completed_at: 2026-08-01
---

# Tighten access control and reactive surface in Swift SDK

## Objective

Shrink the Swift SDK's public surface to what consumers should actually touch,
resolving the access-control findings from the API review
(`docs/internal/api-reviews/2026-08-01-swift-sdk.md`): **I1, I2, N1, N2**. Today
an internal transport class and writable reactive primitives are `public`, and
several exports are dead.

## Tasks

- [x] **I1** Make `Connection` and its members `internal` (`Connection.swift:7`).
      No public API returns or accepts it — it is a pure implementation detail.
      Keep `WebSocketTransport` / `URLSessionWebSocketTransport` public (the
      legitimate `webSocketFactory` injection seam)
- [x] **I2** Give the reactive primitives a read-only public view — made
      `Observable.set`/`init` and `EventStream.emit`/`init` internal
      (`Emitter.swift`), so `Pool.members$`/`matched$`/`proposals$`/`claimRejected$`
      and `Presence.presence$` are read-only (`value`/`stream`/`subscribe` stay
      public) without adding a protocol. Chose Swift-idiomatic internal-mutation
      over a `ReadonlyObservable` type because task `01kyz1jz9` (I5) converts these
      accessors to native `AsyncStream` — the coherent Swift end-state
- [x] **N1** Delete the unused public `StarfishFrameError` (`StarfishError.swift`)
- [x] **N2** Remove the never-thrown `ErrorCode` cases `noWebSocket`, `notInPool`,
      `poolModeNotAllowed` (`StarfishError.swift`)
- [x] Run the SDK verification suite (`swift build`, `swift test`) — both pass;
      152 tests, 0 failures (21 integration tests skipped, need a live server)

## Acceptance Criteria

- `Connection` is no longer part of the public API; the SDK still builds/tests
- Public reactive accessors cannot mutate SDK state (no public `set`/`emit`)
- No dead public exports (`StarfishFrameError`) or unused error codes remain
- `swift build` and `swift test` pass
