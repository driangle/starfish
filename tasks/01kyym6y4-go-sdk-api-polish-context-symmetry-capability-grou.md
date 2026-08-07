---
title: "Go SDK API polish: context symmetry, capability grouping, and GoDoc"
id: "01kyym6y4"
phase: mvp
status: completed
priority: low
type: chore
tags: ["api-review", "golang", "sdk"]
touches: ["sdk/golang"]
created_at: "2026-08-01"
dependencies: ["01kxnr7r4"]
completed_at: 2026-08-07
---

# Go SDK API polish: context symmetry, capability grouping, and GoDoc

## Objective

Lower-severity consistency and documentation cleanups for the Go SDK
(`sdks/golang/starfish/`) surfaced by the API review. None break caller code;
they raise the professional finish. Source: API review of task `01kxnr7r4`.

## Problems

### Context & lifecycle symmetry
- `Disconnect()` (`client.go:163`) takes no `ctx` and returns nothing, while
  `Connect(ctx) error` does both. Consider `Disconnect(ctx) error` for a bounded
  graceful close.
- Reconnect dials with a fresh `context.Background()` (`client.go:484`;
  `rtc_peer_connection.go:164`), so an in-flight reconnect can't be cancelled via
  the caller's context. Document this, or thread a cancellable context.
  *(`Media.Share` ctx is handled in the media task `01kyym6p8`.)*

### Capability grouping
- `Client` reaches capabilities inconsistently: `Pool()` is a method, but `Media`
  is an exported mutable field (`client.go:35`), and the seven RTC methods
  (`ConnectRTC`, `RTCSend`, `RTCPeers`, …) are flat on `Client`. Consider a
  `Media()` accessor (unexport the field) and an `RTC()` sub-accessor.

### GoDoc gaps
- Const blocks lacking per-symbol/group doc: `data.go:13-14,21-28` (`Scope*`,
  `Op*`), `types.go:7-10` (connection states), `limits.go:6-10` (`Max*` sizes),
  `transport.go:7-8` (`TransportWS/RTC`), `rtc.go:21-23` (channel labels).
- Undocumented exported fields: `JoinOptions`/`JoinResult` (`session.go`),
  `PublishOptions` (`topics.go:88-93`), pool event structs (`pool_types.go:31-87`),
  RTC structs `RTCPeerInfo`/`ICEServer`/`SessionDescription`/`ICECandidateInit`
  (`rtc_types.go`).
- `RemoteTrack` interface methods `ID/Kind/StreamID` (`rtc_types.go:119-121`)
  undocumented while `TrackLocal.ID` is.
- GoDoc spec cross-references (`§7.3`, `M7`, …) in pool/join files can't be
  resolved by external readers — gloss or link.

### Error-string nits
- Manual `"starfish:"` prefix on wrapped errors (`connection.go:37,85,97,120`;
  `clock.go:43,94`; `client.go:126`) is redundant with `%w`.
- Capitalized / wrong-initialism error labels: `"Pool name"`, `"Target id"`,
  `"From id"` (`pool.go:120-157`) — lowercase and use `ID`.
- `Target.MarshalJSON` doc says it returns `nil` bytes but returns `null`
  (`frame.go:30-41`) — fix the comment.

## Tasks

- [x] Decide and apply `Disconnect(ctx) error` (or document the current contract)
- [x] Document reconnect's context behavior (or make it cancellable)
- [x] Add `Media()` accessor + unexport the field; add an `RTC()` sub-accessor
- [x] Add GoDoc to all exported constants and struct fields flagged above
- [x] Document `RemoteTrack` interface methods; gloss spec cross-references
- [x] Drop redundant `"starfish:"` error prefixes; lowercase error labels; fix
      the `Target.MarshalJSON` doc

## Acceptance Criteria

- Every exported symbol (incl. constants and struct fields) has a GoDoc comment
- `Client` capabilities are reached consistently (accessors, not a mix of field +
  methods) — or the chosen convention is documented
- `go vet ./...` and the SDK test suite pass
