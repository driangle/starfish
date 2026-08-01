---
id: "01kyfad06"
phase: mvp
title: "Naming and polish pass in TS SDK public API"
status: pending
priority: low
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "api", "ts-api-review"]
created_at: 2026-07-26
---

# Naming and polish pass in TS SDK public API

## Objective

Apply the low-severity naming/polish findings (**L1–L11**) from the API review
(`docs/internal/api-reviews/2026-07-26-ts-sdk.md`). Individually minor, but collectively they
make the surface read more predictably. Best batched into passes that already touch
these files. Project is pre-release, so renames are free.

## Tasks

- [ ] **L1** `connection$` → `connectionState$` (emits `ConnectionState`, not a connection)
- [ ] **L2** `changed$` → `dataChanged$`; `key$(key)` → `keyChanges$(key)`
- [ ] **L3** Rename the `save`/`get` pair (reads as a property getter) → `read`/`write`
      or `getData`/`saveData`
- [ ] **L4** Clarify `clients$` (includes self) vs `peers$` (excludes self) via names
      (`allClients$`/`otherClients$`) or JSDoc
- [ ] **L5** `Media` `"streamended"` event casing → `"streamEnded"` / `"stream-ended"`
      (folds into M2 if media moves to streams)
- [ ] **L6** `DeliveryOptions.reliability: "latest"` — move coalescing semantics out of
      the `reliability` field (`retention?` or rename field to `mode`)
- [ ] **L7** Add units to time fields: `baseDelayMs`/`maxDelayMs`/`ttlMs` (or JSDoc)
- [ ] **L8** `StarfishHeader.v?: 1` → `version` (wire-name can stay `v` via serialization)
- [ ] **L9** `Clock.at` → `scheduleAt`/`runAt`; return an `Unsubscribe`-style cancel
      instead of an env-specific timer type
- [ ] **L10** `RTCOptions.factory` → `peerConnectionFactory`; document or normalize the
      mixed `DataOp` grammar (`set.add` vs bare `replace`)
- [ ] **L11** Reconcile divergent shapes for one concept: `send(to: string|string[])`
      vs `ShareOptions.to: string[]`; `RemoteStream.topic: string|null` vs
      `ShareOptions.topic?: string` (null vs undefined); note `ConnectionState` vs
      `RTCPeerState` and `join` (session) vs `enter` (pool) divergences deliberately
- [ ] Add/refresh JSDoc on public symbols touched (JSDoc coverage was thin)
- [ ] Update examples/docs affected by renames; run the SDK verification suite

## Acceptance Criteria

- Public names convey what they emit/do; units are explicit
- Divergent representations of one concept are unified or deliberately documented
- Public symbols touched have JSDoc; all four SDK checks pass
