---
title: "Reduce Go SDK public surface: unexport protocol plumbing and return typed results"
id: "01kyym6y3"
phase: mvp
status: pending
priority: medium
type: chore
tags: ["api-review", "golang", "sdk"]
created_at: "2026-08-01"
dependencies: ["01kxnr7r4"]
---

# Reduce Go SDK public surface: unexport protocol plumbing and return typed results

## Objective

Low-level wire-protocol types leak into the caller-facing API of the Go SDK
(`sdks/golang/starfish/`), and some exported symbols are dead or unreachable.
Shrink the public surface to what callers actually need and return typed results
instead of raw frames. Source: API review of task `01kxnr7r4`.

## Problems

### Wire-protocol leakage
- `Handler func(*Frame)` (`events.go`) hands raw `*Frame` to every `On*`
  callback; callers dig through `f.Payload["…"]` (untyped `map[string]any`).
- `Pool.Enter`, `Pool.EnterPolicy`, `Pool.Assign` return `(*Frame, error)`
  (`pool.go:43,54,169`) — inconsistent with `joinProject` (typed `*JoinResult`)
  and pool matches (typed `PoolMatchedEvent`).
- Exported protocol plumbing with no external users (grep-confirmed, incl.
  `integration/`): `Frame`, `Header`, `HelloPayload`, `WelcomePayload`,
  `MarshalFrame`, `UnmarshalFrame`, `NewHelloFrame`, `NewResumeFrame`,
  `ParseWelcome`, `ParseErrorPayload`, `IDGenerator`.
  - Note: `ParseWelcome`/`ParseErrorPayload` signatures also change in the error
    task `01kyym6p6`; coordinate.
  - `Frame` is used in the README `On` example — if it must stay public, document
    it as a low-level escape hatch rather than unexporting.

### Dead / unreachable exported code (verified)
- `HelloPayload` (`handshake.go:6`) — defined, never constructed (hello frame is
  a hand-written `map[string]any`).
- `RTCDisconnected` (`rtc_types.go:14`) — exported state, never assigned
  (teardown deletes the peer entry). Wire it into the teardown transition or remove.
- `Underlying()` on `pionRemoteTrack`/`pionPeerConnection`
  (`rtc_pion.go:192,205`) — exported methods on unexported types → unreachable
  externally; `RemoteTrack`'s doc wrongly points at them. Drop and rely on
  `RawRemoteTrack` / `Client.PeerConnection`; fix the doc.
- `mediaReceiver.Tracks`/`RemoteStreams` (`media_receiver.go:139,153`) — exported
  methods on an unexported type; capitalization is dead signal. Lowercase them
  (public surface is `Media.Tracks`/`RemoteStreams`). *(Overlaps the media task
  `01kyym6p8` — do wherever the Track/Stream rename lands.)*

## Tasks

- [ ] Define typed pool result structs (mirroring `JoinResult`) and change
      `Pool.Enter`/`EnterPolicy`/`Assign` to return them (or `error`-only if the
      reply carries nothing the caller needs)
- [ ] Give handlers a typed event view instead of raw `*Frame` (or document
      `Frame` as an intentional low-level escape hatch)
- [ ] Unexport protocol plumbing that has no external callers
- [ ] Remove `HelloPayload`
- [ ] Wire `RTCDisconnected` into teardown, or remove it
- [ ] Remove the unreachable `Underlying()` methods and fix the `RemoteTrack` doc
- [ ] Update tests and `integration/` callers

## Acceptance Criteria

- `go doc ./starfish` shows no unused protocol plumbing in the public surface
  (or each remaining low-level export is explicitly documented as an escape hatch)
- Pool operations return typed results, not `*Frame`
- No exported-but-unreachable symbols remain
- `go vet ./...` and the SDK test suite pass
