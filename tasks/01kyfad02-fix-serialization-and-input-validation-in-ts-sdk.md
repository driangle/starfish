---
id: "01kyfad02"
title: "Fix serialization and input validation in TS SDK"
status: completed
priority: high
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "bug", "ts-api-review"]
touches: ["sdk/typescript"]
created_at: 2026-07-26
completed_at: 2026-07-29
---

# Fix serialization and input validation in TS SDK

## Objective

Close the validation/serialization gaps from the API review
(`docs/internal/api-reviews/2026-07-26-ts-sdk.md`): findings **M4, M12, M17** plus the
low-severity boundary-validation items. These currently allow silent data
corruption and raw `TypeError`s to escape instead of typed `StarfishError`s.

## Tasks

- [x] **M4** `validateSerializable` (`validate.ts`) accepts any keyless object, so
      `Map`/`Set` serialize to `{}` (data loss), `Date` round-trips asymmetrically,
      and `NaN`/`Infinity` become `null`. Reject non-plain objects (Map/Set/Date/
      TypedArray) and non-finite numbers with an actionable message
- [x] **M12** `validateTopicName` (`limits.ts:21`) measures UTF-16 `.length`; switch
      to `new TextEncoder().encode(topic).byteLength` for parity with the other limits
      (and fix the "characters" wording); also reject empty/whitespace/non-string topics
- [x] **M17** `Data.save`/`get` (`data.ts:76-104`) build `DataResult` from
      `response.payload!.x as T` casts; validate the response shape and throw a
      `StarfishError` on malformed/absent payloads. Apply the same to the handshake
      non-null assertions in `connection.ts:129-133`
- [x] Boundary validation (Low): reject empty-string required IDs (session, data
      `key`, `send` `to`, pool names); validate `pool.enter` `groupSize` and
      `pool.assign` `groups`; clamp negative delays in `computeReconnectDelay`
- [x] Enforce `MAX_CLIENT_META_SIZE` on `client.meta` / `JoinOptions.meta` at the boundary
- [x] Add tests covering each rejection/validation path
- [x] Run the SDK verification suite (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- Values that `JSON.stringify` would corrupt are rejected with an actionable error
- Topic-name limits are measured in bytes; empty identifiers are rejected
- Malformed server responses surface as `StarfishError`, not raw `TypeError`
- Regression tests cover the new validation; all four SDK checks pass
