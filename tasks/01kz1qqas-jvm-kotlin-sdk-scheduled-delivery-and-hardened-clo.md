---
id: "01kz1qqas"
title: "JVM/Kotlin SDK: scheduled delivery and hardened clock sync"
status: completed
priority: medium
effort: medium
phase: mvp
dependencies: ["76507"]
tags: ["sdk", "scheduling", "clock"]
touches: ["sdk/jvm"]
created_at: 2026-08-02
completed_at: 2026-08-04
---

# JVM/Kotlin SDK: scheduled delivery and hardened clock sync

## Objective

Implement client-side synchronized scheduled delivery and hardened clock sync
per §22 (§22.1–§22.3) of `protocol/spec/starfish-v0.1.md` in the JVM/Kotlin SDK
(`sdks/jvm`). Mirror the TypeScript SDK (`01kz1qqae`). Two halves:

1. **Scheduled delivery (`execAt`).** Add an `execAt` send option to
   `publish` / `send` / `broadcast`, and, on receipt, **hold** a frame carrying
   `execAt` until `clock.now() >= execAt` before surfacing it. Fire on arrival
   when the clock is unsynced or `execAt` is in the past.
2. **Hardened clock sync.** Replace median-of-samples with the filtered,
   minimum-RTT offset estimator; add periodic re-sync with drift-rate
   extrapolation; expose the clock uncertainty (`clock.error`, ≈ minRtt/2).

## Tasks

- [x] `execAt` send option on `publish`, `send`, `broadcast` (sets `header.execAt`)
- [x] Receiver-side scheduler: hold frames with `execAt` until the synced time,
      then surface through the normal flow; cap the schedule horizon
- [x] Fire-on-arrival fallback when the clock is unsynced or `execAt` is past
- [x] Filtered offset estimation: N≥5 samples, keep minimum-RTT sample(s)
- [x] Periodic re-sync + drift-rate extrapolation in `clock.now()`
- [x] Expose `clock.error` (estimated uncertainty in ms)
- [x] Tests: scheduled surface timing, min-RTT filtering, drift, fire-on-arrival

## Acceptance Criteria

- A message published/sent/broadcast with `execAt` surfaces on the receiver at
  `clock.now() ≈ execAt`, not on arrival.
- Unsynced receivers surface immediately (no indefinite buffering).
- `clock.now()` uses the minimum-RTT offset and drift correction; `clock.error`
  reflects the current uncertainty.
- The Gradle build and test tasks pass.
