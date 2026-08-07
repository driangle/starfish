---
id: "01kz1qqaw"
title: "Integration tests: synchronized scheduled delivery"
status: completed
priority: medium
effort: medium
phase: mvp
dependencies: ["76507"]
tags: ["test", "scheduling", "integration"]
touches: ["sdk/typescript", "server/typescript"]
created_at: 2026-08-02
completed_at: 2026-08-04
---

# Integration tests: synchronized scheduled delivery

## Objective

End-to-end verification that a timed cue (§22.3 of
`protocol/spec/starfish-v0.1.md`) fires simultaneously across clients: two or
more connected clients receive a scheduled `execAt` cue and surface it within a
bounded window of each other's synced time. Depends on the server and SDK
implementation tasks (`01kz1qqa4`/`01kz1qqa8`/`01kz1qqab`,
`01kz1qqae`/`01kz1qqah`/`01kz1qqam`/`01kz1qqap`/`01kz1qqas`).

## Tasks

- [x] Two clients sync clocks against the test server, then one publishes a
      `topic/publish` (and separately a `broadcast`) with `execAt = now + lead`
- [x] Assert both receivers surface the cue at their local `clock.now() ≈ execAt`
      and within a bounded skew of each other
- [x] Assert the server forwards immediately (delivery timestamp ≪ `execAt`),
      confirming receiver-side scheduling — not server buffering
- [x] Assert `execAt` in the past surfaces immediately (fire-on-arrival)
- [x] Assert an unsynced client surfaces on arrival rather than buffering
- [x] Cover at least the reference server + SDK; note any cross-SDK coverage gaps

## Acceptance Criteria

- Scheduled cues surface within the target skew window across clients on a
  synced clock.
- Server forwards scheduled frames without buffering to `execAt`.
- Past/unsynced cases degrade to fire-on-arrival.
- Tests run green in the integration-test harness.
