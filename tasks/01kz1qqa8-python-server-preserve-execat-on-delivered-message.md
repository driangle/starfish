---
id: "01kz1qqa8"
title: "Python server: preserve execAt on delivered messages"
status: completed
priority: medium
effort: medium
phase: mvp
dependencies: ["76507"]
tags: ["server", "scheduling"]
touches: ["server/python"]
created_at: 2026-08-02
completed_at: 2026-08-03
---

# Python server: preserve execAt on delivered messages

## Objective

Support synchronized scheduled delivery (§4.6, §22.3 of
`protocol/spec/starfish-v0.1.md`) in the Python server. Scheduling is
receiver-side; the server MUST **preserve** `header.execAt` when it rewrites or
forwards a frame so the receiver can hold the payload until the cue time.

Mirror the TypeScript server change (`01kz1qqa4`): carry `execAt` through the
delivered `topic/message`, `message/message`, and `session/broadcast` frames in
`servers/python`.

## Tasks

- [x] Add `execAt` to the frame header model/schema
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
- The project's lint/type/test targets pass.
