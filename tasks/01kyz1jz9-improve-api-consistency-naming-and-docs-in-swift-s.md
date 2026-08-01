---
id: "01kyz1jz9"
title: "Improve API consistency, naming and docs in Swift SDK"
status: pending
priority: medium
phase: mvp
dependencies: ["01kxnr7rk"]
tags: ["swift", "sdk", "api", "swift-api-review"]
created_at: 2026-08-01
---

# Improve API consistency, naming and docs in Swift SDK

## Objective

Resolve the cross-cutting consistency, naming, and documentation findings from
the API review (`docs/internal/api-reviews/2026-08-01-swift-sdk.md`): **I3, I5,
I7, N3, N4, N5, N6, N7, N8**. The same concepts are surfaced several ways today,
and a few names/conventions drift from the other SDKs or from Swift idiom.

## Tasks

- [ ] **I3** Pick one subsystem-layering model and apply it uniformly: expose
      objects (`client.pool`, `client.presence`, `client.data`, `client.topics`,
      `client.messaging`, `client.media`) and drop the flattened duplicates
      (`enterPool`/`leavePool`/`poolMembers`/`poolMatched`/`presenceStream`,
      `StarfishClient.swift:278-341`), or flatten everything — not both
- [ ] **I5** Drop the Rx/TS `$` suffix from public property names — expose
      Swift-native `AsyncStream` properties (e.g. `Pool.members`,
      `Presence.presence`, `Media.remoteStreams`) and keep the `$`-named
      `Observable`/`EventStream` internal (`Pool.swift:10-13`, `Presence.swift:9`,
      `Media.swift:67`)
- [ ] **I7** Align cross-SDK names: `PoolMatchResult` → match TS `PoolMatchedEvent`
      (`Types.swift:477`); reconcile `AuthConfig` vs Python `AuthOptions`
      (`Types.swift:261`); add a `WebSocketFactory` typealias to mirror
      `PeerConnectionFactory` (`Types.swift:303`, `RTCTypes.swift:91`)
- [ ] **N3** Normalize "RTC" casing across method names (`rtcSend`/`rtcPeers` vs
      `connectRTC`/`disconnectRTC`/`isRTCEnabled`, `StarfishClient.swift:155-186`)
- [ ] **N4** Rename cryptic public header fields `StarfishHeader.v`/`ts` to
      `version`/`timestamp`, mapping names in serialization (`Types.swift:528,533`)
- [ ] **N5** Return `Unsubscribe` from `at(serverTime:callback:)` instead of
      `Task<Void, Never>` (`StarfishClient.swift:358`)
- [ ] **N6** Unify the "RTC not enabled" signal — `client.media` returns `nil`
      while `connectRTC`/`rtcSend`/`disconnectRTC` throw (`StarfishClient.swift:156-205`)
- [ ] **N7** Doc-comment the protocol enums `FrameKind`, `TransportKind`,
      `Reliability`, `Ordering`, `PreferredTransport`, `Priority`, `DataOp`,
      `DataScope` (`Types.swift:145-201`)
- [ ] **N8** Reconsider the `enterPool(_:pool:)` labelling so the pool name isn't a
      trailing label after the options (`StarfishClient.swift:316`, `Pool.swift:23`)
- [ ] Update examples/docs affected by the renames; run the SDK verification suite
      (`swift build`, `swift test`)

## Acceptance Criteria

- One subsystem-access pattern; no duplicated flat/​object surface for the same call
- No `$`-suffixed public property names; public streams are `AsyncStream`
- Cross-SDK names aligned (`PoolMatchedEvent`, auth options, factory typealiases)
- Consistent RTC casing, non-cryptic header field names, `Unsubscribe` cancel
  tokens, one RTC-disabled convention, documented protocol enums
- `swift build` and `swift test` pass
