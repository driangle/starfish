---
id: "01ky76ga3"
title: "Go SDK: WebRTC media sharing with scoped addressing"
status: completed
priority: medium
effort: large
phase: mvp
dependencies: ["01ky7642z", "01ky76hzg"]
tags: ["sdk", "go", "media", "webrtc"]
touches: ["sdk/golang"]
created_at: 2026-07-23
completed_at: 2026-07-25
---

# Go SDK: WebRTC media sharing with scoped addressing

## Objective

Implement an idiomatic media API in the Go SDK (`sdks/golang/`) on top of the RTC
data-plane (`01ky76hzg`), following `protocol/rfcs/0001-realtime-media.md`. Clients
`Share` local media (pion `TrackLocal`) scoped to the session, a subset of peers,
or a topic, and receive remote tracks tagged by peer/topic. Mesh topology only;
keep the declarative-scope seams so an SFU can be added later without app changes.

## Tasks

- [x] Add `client.Media` API: `Share(track, scope)` → `Publication` (SetEnabled/ReplaceTrack/Stop),
      `Subscribe(topic)` / `Unsubscribe(topic)`.
- [x] Implement scope resolution: session / audience `[]peerID` / topic
      (subscribers via the existing `topic/peers` map).
- [x] Implement perfect-negotiation renegotiation over the `rtc` signaling frames.
- [x] Implement the `media.map` track↔topic tag over the control channel; surface
      remote media via a channel `client.Media.Tracks()` yielding `RemoteStream{PeerID, Topic, Track}`.
- [x] Provide a raw escape hatch to the underlying pion `PeerConnection`.
- [x] Keep SFU seams honored (declarative scope; no peer-only hardcoding).
- [x] Unit + integration tests (two Go peers exchange a track).
- [x] Run the Go SDK build/vet/test suite green.

## Acceptance Criteria

- `Share` works for all three scopes; `Publication` supports enable/replace/stop.
- Track add/remove after connection renegotiates correctly (no glare deadlock).
- Remote media delivered on a channel as `RemoteStream{PeerID, Topic, Track}`.
- API is idiomatic Go and consistent with the media addressing model.
- Tests pass; `taskmd validate` passes.
