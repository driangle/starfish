---
title: "Reduce Go SDK public surface: unexport protocol plumbing and return typed results"
id: "01kyym6y3"
phase: mvp
status: completed
priority: medium
type: chore
tags: ["api-review", "golang", "sdk"]
touches: ["sdk/golang", "bridge"]
created_at: "2026-08-01"
dependencies: ["01kxnr7r4"]
completed_at: 2026-08-01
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

- [x] Added `PoolEnterResult{Pool, Members}`; `Pool.Enter`/`EnterPolicy` now
      return `(*PoolEnterResult, error)` (resolved pool name + roster snapshot).
      `Pool.Assign` returns `error` only (its reply is a bare ack).
- [x] Documented `Frame`/`Header`/`Target` as intentional low-level escape hatches
      (they have 94/50 external references — handlers, bridge, examples all use
      them). Deferred a parallel typed event view as a larger design change, not a
      surface-reduction cleanup.
- [x] Unexported the zero-external-ref plumbing: `MarshalFrame`→`marshalFrame`,
      `UnmarshalFrame`→`unmarshalFrame`, `NewHelloFrame`→`newHelloFrame`,
      `NewResumeFrame`→`newResumeFrame`, `ParseWelcome`→`parseWelcome`,
      `WelcomePayload`→`welcomePayload`, `IDGenerator`→`idGenerator`, and removed
      the now-unused exported `ParseErrorPayload` wrapper. (`idGenerator`'s
      `Next`/`NextMessage` stay capitalized — harmless, hidden from `go doc` once
      the type is unexported.)
- [x] Removed `HelloPayload` (dead)
- [x] Removed `RTCDisconnected` (never produced; teardown deletes the peer entry)
- [x] Removed the unreachable `Underlying()` methods and fixed the `RemoteTrack` doc
- [x] Bonus: lowercased the exported-on-unexported-type `mediaReceiver.Tracks`/
      `RemoteStreams` → `tracks`/`remoteStreams`
- [x] Updated SDK tests, `integration/` callers, and the `bridge` module

## Acceptance Criteria

- `go doc ./starfish` shows no unused protocol plumbing in the public surface
  (or each remaining low-level export is explicitly documented as an escape hatch)
- Pool operations return typed results, not `*Frame`
- No exported-but-unreachable symbols remain
- `go vet ./...` and the SDK test suite pass
