---
title: "Polish the Go SDK media API"
id: "01kyym6p8"
phase: mvp
status: completed
priority: medium
type: chore
tags: ["api-review", "golang", "sdk", "media"]
touches: ["sdk/golang"]
created_at: "2026-08-01"
dependencies: ["01kxnr7r4"]
completed_at: 2026-08-07
---

# Polish the Go SDK media API

## Objective

The media surface of the Go SDK (`sdks/golang/starfish/media*.go`) is small and
cohesive but has inconsistent vocabulary, undocumented lossy behavior, and uneven
error contracts. Source: API review of task `01kxnr7r4`.

## Problems

- **Track/Stream vocabulary is inconsistent** (`media.go:67` vs `72,78,84`):
  `Tracks()` returns `<-chan RemoteStream`, but neighbours are `RemoteStreams()`,
  `OnStream`, `OnStreamEnded`, type `RemoteStream`. Rename `Tracks()` →
  `Streams()`; reserve "track" for the outbound `Share(track TrackLocal)` side.
- **Lossy channel delivery is undocumented** (`media.go:65-69`,
  `media_receiver.go:16,213`): `Tracks()`'s doc promises "each new one," but a
  full 32-slot buffer silently drops streams (`trySend`). Document the
  buffered/lossy contract, or steer users to `OnStream` for lossless delivery.
- **Inconsistent error contracts on `Publication`** (`media_publication.go:34,38,44`):
  `ReplaceTrack` returns `error`, but `SetEnabled` and `Stop` do the same class of
  work (`ReplaceTrack`/renegotiate) and swallow the result with `_ =`. Make the
  three consistent (all return `error`, or document why enable/stop are
  fire-and-forget).
- **`Share` lacks `context.Context`** (`media.go:41`) — it does network work
  (`p.rtc.connect`, renegotiation) but takes no `ctx`, unlike its siblings
  `Subscribe`/`Unsubscribe`. Add `ctx` as the first arg.
- **Pass-through errors unwrapped** (`media.go:48,62`;
  `media_publication.go:39`) — wrap with `%w` and operation context. *(Coordinate
  with the error task `01kyym6p6`.)*
- Nits: detached/duplicate `Publication` doc comment (`media_publication.go:3-5`);
  dead unexported type `remoteTrackEvent` (`media_types.go:62`); nil-`*ShareOptions`
  sentinel could be a zero-value `ShareOptions{}` (`media.go:41`).
- Note: `ShareOptions.Simulcast any` removal is tracked in the typed-fields task
  `01kyym6p7`; the `mediaReceiver.Tracks/RemoteStreams` lowercasing is tracked in
  `01kyym6y3` — fold it in here if the Track/Stream rename lands first.

## Tasks

- [x] Rename `Media.Tracks()` → `Streams()` (or `StreamChan()`); align inbound
      vocabulary on "stream"
- [x] Document the buffered/lossy contract on the stream channel accessor
- [x] Make `Publication` mutators consistent on error reporting
      (`SetEnabled`/`Stop`/`ReplaceTrack`)
- [x] Add `ctx context.Context` to `Media.Share`
- [x] Wrap media pass-through errors with `%w`
- [x] Remove dead `remoteTrackEvent` and the duplicate `Publication` doc comment
- [x] Update tests and `integration/` callers

## Acceptance Criteria

- Inbound media API uses consistent "stream" vocabulary
- Lossy delivery semantics are documented on the public method
- `Publication` mutators have a consistent, documented error contract
- `go vet ./...` and the SDK test suite pass
