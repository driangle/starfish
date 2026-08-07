---
id: "01kyz1jz9"
title: "Improve API consistency, naming and docs in Swift SDK"
status: completed
priority: medium
phase: mvp
dependencies: ["01kxnr7rk"]
tags: ["swift", "sdk", "api", "swift-api-review"]
touches: ["sdk/swift", "docs"]
created_at: 2026-08-01
completed_at: 2026-08-01
---

# Improve API consistency, naming and docs in Swift SDK

## Objective

Resolve the cross-cutting consistency, naming, and documentation findings from
the API review (`docs/internal/api-reviews/2026-08-01-swift-sdk.md`): **I3, I5,
I7, N3, N4, N5, N6, N7, N8**. The same concepts are surfaced several ways today,
and a few names/conventions drift from the other SDKs or from Swift idiom.

## Tasks

- [x] **I3** Full sub-objects (user's choice): made
      `DataModule`/`Topics`/`Messaging` public; `StarfishClient` now exposes
      `data`/`topics`/`messaging`/`pool`/`presence`/`media`/`rtc` and all flat
      duplicates were removed. Session/connection lifecycle (join/leave/connect/
      clients/peers) stays on the client
- [x] **I5** Dropped the `$` from the public surface: `Observable`/`EventStream`
      backings are now internal; public props are Swift-native — snapshot +
      `…Updates` for stateful (`pool.members`/`membersUpdates`,
      `presence.presence`/`presenceUpdates`), plain `AsyncStream` for events
      (`pool.matched`/`proposals`/`claimRejected`, `media.remoteStreamsUpdates`)
- [x] **I7** `PoolMatchResult`→`PoolMatchedEvent`, `AuthConfig`→`AuthOptions`,
      added a `WebSocketFactory` typealias mirroring `PeerConnectionFactory`
- [x] **N3/N6** Resolved together via the idiomatic `client.rtc: RTC?` sub-object
      (new `RTC.swift` facade): one `nil`-when-disabled convention matching
      `client.media`, which also dissolves the mixed RTC method casing
- [x] **N4** `StarfishHeader.v`/`ts` → `version`/`timestamp` with `CodingKeys`
      keeping the `v`/`ts` wire keys (round-trip tests confirm compat)
- [x] **N5** `at(serverTime:)` (client + `Clock`) now returns `Unsubscribe`
- [x] **N7** Doc-commented all eight protocol enums (`FrameKind`…`DataScope`)
- [x] **N8** `Pool.enter` ad-hoc form reordered to `enter(_ poolName:, options:)`
      so the pool name leads (`client.pool.enter("lobby", options:)`)
- [x] Updated the Swift README and all Swift snippets in `docs/guide/*.md` +
      the api-overview comparison table (fixed some pre-existing `frame.from`/
      `frame.type`/`EventFilter(type:)` doc bugs too); `swift build` + `swift test`
      pass — 159 tests, 0 failures (5 new surface tests; 21 integration skipped)

## Acceptance Criteria

- One subsystem-access pattern; no duplicated flat/​object surface for the same call
- No `$`-suffixed public property names; public streams are `AsyncStream`
- Cross-SDK names aligned (`PoolMatchedEvent`, auth options, factory typealiases)
- Consistent RTC casing, non-cryptic header field names, `Unsubscribe` cancel
  tokens, one RTC-disabled convention, documented protocol enums
- `swift build` and `swift test` pass
