---
id: "01kz1qqa4"
title: "TypeScript server: preserve execAt on delivered messages"
status: completed
priority: medium
effort: medium
phase: mvp
dependencies: ["76507"]
tags: ["server", "scheduling"]
touches: ["server/typescript"]
created_at: 2026-08-02
completed_at: 2026-08-03
---

# TypeScript server: preserve execAt on delivered messages

## Objective

Support synchronized scheduled delivery (§4.6, §22.3 of
`protocol/spec/starfish-v0.1.md`) in the TypeScript server. The server does not
schedule anything itself — scheduling is receiver-side — but it MUST **preserve**
`header.execAt` when it rewrites/forwards a frame, otherwise the receiver never
sees the cue time.

The delivered headers are built fresh (dropping optional fields) in
`servers/typescript/src/handler_messaging.ts` — `handleClientSend` (→
`message/message`) and `handleSessionBroadcast` (→ `session/broadcast`) — and in
the topic publish handler (→ `topic/message`). Carry `execAt` through each.

## Tasks

- [x] Add `execAt?: number` to the frame header type in
      `servers/typescript/src/types.ts`
- [x] Preserve `execAt` on delivered `message/message` (`handleClientSend`)
- [x] Preserve `execAt` on delivered `session/broadcast` (`handleSessionBroadcast`)
- [x] Preserve `execAt` on delivered `topic/message` (topic publish handler)
- [x] Reject a non-numeric `execAt` with `protocol.invalid_frame`
- [ ] (Optional) Include `serverRecvTime`/`serverSendTime` in the `clock/sync`
      response for four-timestamp offset estimation (§22)
- [x] Unit tests: `execAt` round-trips through publish, send, and broadcast

## Acceptance Criteria

- A `topic/publish`, `message/send`, or `session/broadcast` carrying `execAt` is
  delivered with the same `execAt` in the event header.
- Frames without `execAt` are unaffected.
- A malformed `execAt` yields `protocol.invalid_frame`.
- `npm run check`, `npm run lint`, and `npm run test` pass.
