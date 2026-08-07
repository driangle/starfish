---
id: "01kyfabsa"
title: "Harden TS SDK connection layer"
status: completed
priority: high
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "bug", "ts-api-review"]
touches: ["sdk/typescript"]
created_at: 2026-07-26
completed_at: 2026-07-29
---

# Harden TS SDK connection layer

## Objective

Fix findings **H4, H5, H6** from the API review
(`docs/internal/api-reviews/2026-07-26-ts-sdk.md`), all in `connection.ts`. The connection
layer currently surfaces failures as hangs or crashes rather than typed
`StarfishError`s:

- **H4** — `connect()` (`connection.ts:34-70`) has no establishment timeout, so a
  socket that never fires `onopen`/`onerror` leaves the promise unsettled forever;
  and it unconditionally reassigns `this.ws`, so a manual `connect()` racing an
  auto-reconnect (`scheduleReconnect` → `connect()`, line 176) creates two sockets
  with the orphaned one still mutating shared state.
- **H5** — inbound `JSON.parse(data)` (`connection.ts:64`) is unguarded; a
  malformed/non-JSON frame throws inside the WS callback.
- **H6** — `MAX_WS_MESSAGE_SIZE` (`limits.ts:3`) is defined but never enforced;
  `connection.send` only validates serializability, so oversized WS messages are
  sent silently (RTC/data/presence all enforce their limits).

## Tasks

- [x] Add a connect-establishment timeout that rejects with a `StarfishError`
      (`CONNECTION_TIMEOUT`) and cleans up the socket/handlers
- [x] Guard `connect()` against concurrent/duplicate connects (short-circuit or
      cancel the in-flight reconnect before opening a new socket); ensure orphaned
      sockets can't mutate live state
- [x] Wrap inbound `JSON.parse` in try/catch; drop or emit a typed error on invalid
      frames (optionally validate basic frame shape before dispatch)
- [x] Enforce `MAX_WS_MESSAGE_SIZE` in `connection.send` via `validatePayloadSize`
      for parity with the RTC/data/presence paths
- [x] Add tests: hung-connect times out; double-connect doesn't orphan a socket;
      malformed inbound frame doesn't crash; oversized WS send throws `PAYLOAD_TOO_LARGE`
- [x] Run the SDK verification suite (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- A stalled connect rejects with a typed error within a bounded time
- Concurrent/duplicate connects cannot orphan a socket or corrupt state
- Malformed inbound frames are handled without throwing out of the WS callback
- Oversized WS messages are rejected client-side with `PAYLOAD_TOO_LARGE`
- Regression tests cover each case; all four SDK checks pass
