---
id: "01kz1qqab"
title: "Go server: preserve execAt on delivered messages"
status: completed
priority: medium
effort: medium
phase: mvp
dependencies: ["76507"]
tags: ["server", "scheduling"]
touches: ["server/golang"]
created_at: 2026-08-02
completed_at: 2026-08-03
---

# Go server: preserve execAt on delivered messages

## Objective

Support synchronized scheduled delivery (§4.6, §22.3 of
`protocol/spec/starfish-v0.1.md`) in the Go server. Scheduling is receiver-side;
the server MUST **preserve** `header.execAt` when it rewrites or forwards a frame
so the receiver can hold the payload until the cue time.

Mirror the TypeScript server change (`01kz1qqa4`): carry `execAt` through the
delivered `topic/message`, `message/message`, and `session/broadcast` frames in
`servers/golang`.

## Tasks

- [x] Add `ExecAt` (`*int64`/`omitempty`) to the frame header struct
- [x] Preserve `execAt` on delivered `message/message`
- [x] Preserve `execAt` on delivered `session/broadcast`
- [x] Preserve `execAt` on delivered `topic/message`
- [x] Reject a non-numeric `execAt` with `protocol.invalid_frame`
- [ ] (Optional) Include `serverRecvTime`/`serverSendTime` in the `clock/sync`
      response for four-timestamp offset estimation (§22)
- [x] Tests: `execAt` round-trips through publish, send, and broadcast

## Acceptance Criteria

- A `topic/publish`, `message/send`, or `session/broadcast` carrying `execAt` is
  delivered with the same `execAt` in the event header.
- Frames without `execAt` are unaffected.
- A malformed `execAt` yields `protocol.invalid_frame`.
- `go build ./...` and `go test ./...` pass.
