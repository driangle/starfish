---
id: "01kysnexw"
title: "Fix TypeScript server: preserve request id on relayed events"
status: completed
priority: medium
effort: small
phase: mvp
dependencies: []
tags: ["server", "typescript", "conformance", "bug"]
touches: ["server/typescript"]
created_at: 2026-07-30
completed_at: 2026-07-30
---

# Fix TypeScript server: preserve request id on relayed events

## Objective

The protocol spec shows relayed/delivered events **preserving the original request
`id`**: `topic/publish`→`topic/message` (§8.3, keeps `msg_023`),
`message/send`→`message/message` (§9.1, keeps `msg_030`), and the
`session/broadcast` delivered event (§10, keeps `msg_040`, documented in task
`01kysm6xt`).

The **Go** reference server matches this — `handler_messaging.go` and
`handler_topic.go` set `ID: f.Header.ID` on delivered events. The **TypeScript**
server diverges: it generates a fresh id via `hub.idGen.messageId()` for every
relayed event, so recipients see a different `id` than the sender's request.

This breaks cross-server conformance and any correlation logic that assumes the
delivered event carries the originating request id. Surfaced while documenting the
broadcast delivered shape (`01kysm6xt`).

## Tasks

- [x] `servers/typescript/src/handler_messaging.ts` — `handleClientSend`: use the
      incoming `frame.header.id` instead of `hub.idGen.messageId()` on the delivered
      `message/message` event
- [x] `servers/typescript/src/handler_messaging.ts` — `handleSessionBroadcast`: use
      `frame.header.id` on the delivered `session/broadcast` event
- [x] `servers/typescript/src/handler_topic.ts` — topic publish path (`topic/message`
      delivery, ~line 121): use `frame.header.id`
- [x] Confirm subscribe/unsubscribe **responses** and `topic/peers` events keep a
      server-generated id (those are not relays of a client request and should NOT
      change)
- [x] Add/adjust a server test asserting the delivered event's `id` equals the
      request `id` for send, publish, and broadcast
- [x] Run `servers/typescript` verification: `npm run check`, `npm run lint`, `npm run test`

## Acceptance Criteria

- Delivered `message/message`, `topic/message`, and `session/broadcast` events carry
  the same `id` as the originating request, matching the Go server and spec §8.3/§9.1/§10
- Subscribe/unsubscribe responses and `topic/peers` events are unaffected
- TypeScript server verification passes
