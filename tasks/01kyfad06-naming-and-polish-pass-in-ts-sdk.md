---
id: "01kyfad06"
phase: mvp
title: "Naming and polish pass in TS SDK public API"
status: completed
priority: low
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "api", "ts-api-review"]
touches: ["sdk/typescript", "adapters", "docs"]
created_at: 2026-07-26
---

# Naming and polish pass in TS SDK public API

## Objective

Apply the low-severity naming/polish findings (**L1–L11**) from the API review
(`docs/internal/api-reviews/2026-07-26-ts-sdk.md`). Individually minor, but collectively they
make the surface read more predictably. Best batched into passes that already touch
these files. Project is pre-release, so renames are free.

## Tasks

- [x] **L1** `connection$` → `connectionState$` (emits `ConnectionState`, not a connection)
- [x] **L2** `changed$` → `changes$`; `key$(key)` → `keyChanges$(key)` (see note)
- [x] **L3** `save`/`get` (see note — already migrated to the idiomatic `set`/`get` pair)
- [x] **L4** Clarify `clients$` (includes self) vs `peers$` (excludes self) — JSDoc added
- [x] **L5** Media stream events — already `streamAdded$` / `streamEnded$` streams (folded into M2)
- [x] **L6** `DeliveryOptions.reliability: "latest"` — documented deliberately (see note)
- [x] **L7** Units on time fields: `baseDelay`/`maxDelay` → `baseDelayMs`/`maxDelayMs`; `ttl`/`execAt` JSDoc'd (see note)
- [x] **L8** `StarfishHeader.v` — documented deliberately as the wire version field (see note)
- [x] **L9** `Clock.at` → `runAt`; returns an `Unsubscribe`-style cancel
- [x] **L10** `RTCOptions.factory` already `peerConnectionFactory`; `StateOp` grammar documented
- [x] **L11** Divergent shapes documented deliberately (`send.to`/`ShareOptions.to`,
      `RemoteStream.topic` null vs `ShareOptions.topic` undefined, `ConnectionState` vs
      `RTCPeerState`, session `join` vs pool `enter`)
- [x] Add/refresh JSDoc on public symbols touched
- [x] Update examples/docs affected by renames; run the SDK verification suite

## Acceptance Criteria

- Public names convey what they emit/do; units are explicit
- Divergent representations of one concept are unified or deliberately documented
- Public symbols touched have JSDoc; all four SDK checks pass

## Notes

The codebase had drifted well past the 2026-07-26 review; several items were already
resolved (L5 media streams, L10 `peerConnectionFactory`) or superseded.

- **L2** — Renamed `changed$` → `changes$` and `key$` → `keyChanges$`. Kept noun form
  (not the review's `dataChanged$`), which reads better now that these live under
  `client.state.*` (`client.state.dataChanged$` would be redundant).
- **L3** — The `save`/`get` mismatch is already gone: the store now exposes the symmetric,
  idiomatic `set`/`get` pair (Map/Storage-like). Renaming to `read`/`write` would be a
  regression, so left as-is.
- **L6 / L8** — `reliability: "latest"` and `StarfishHeader.v` are wire-level fields shared
  verbatim by every SDK and the protocol schema/vectors. Renaming them in the TS SDK alone
  would break cross-SDK/wire consistency, so both are documented deliberately (via JSDoc)
  rather than renamed — the "deliberately documented" path the acceptance criteria allow.
- **L7** — `baseDelay`/`maxDelay` (TS-local reconnect config) renamed to `*Ms`. `ttl`/`execAt`
  are wire header fields, so their units were added via JSDoc instead of renaming.
- Consumers updated to match the renames: TS examples, the p5js and three.js adapters
  (source + test mocks), the docs site (TS tabs only — Python/Swift tabs left untouched),
  and SDK integration tests. All four checks pass for the SDK and both adapters.
