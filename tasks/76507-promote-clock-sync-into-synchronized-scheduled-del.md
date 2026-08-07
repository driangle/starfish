---
id: "76507"
title: "Promote clock sync into synchronized scheduled delivery (timed cues)"
status: completed
dependencies: []
tags: []
touches: ["protocol"]
sync_source: github
external_id: "19"
phase: critical-feedback
completed_at: 2026-08-02
---

## Problem

Synchronized performance across machines is a headline goal of Starfish, yet:

- Clock sync (§22) is a bare median-of-3 RTT offset with no outlier rejection or drift-rate estimation.
- Coordinated timing exists only as **SDK sugar** (`starfish.at(time, cb)`, §22/§24) with no protocol backing.

Over jittery networks, "everyone blackout **now**" (a broadcast/topic message) fires at different wall-clock times on each client. Live performance needs "everyone blackout at **T**."

## Proposal

1. **Protocol-level scheduled delivery.** Add a `header.execAt` (server-time, ms) so a cue fires simultaneously across clients that have a synced clock — the OSC-timetag idea made first-class. Applies to broadcast, topic, and direct messages.
2. **Stronger sync guidance.** Specify filtered offset estimation (outlier rejection, e.g. keep the minimum-RTT sample rather than the median; drift-rate estimation) so `clock.now()` is tight enough to trust for scheduling.

## Why it matters

For a protocol whose headline use case is networked performance and synchronized installations, this moves timing from "you can build it on top" to "it's in the box." Croquet/Multisynq's entire differentiator (rated "strong" for creative fit in the project's own comparison) is deterministic synchronized time; OSC bundle timetags have provided scheduled delivery for two decades.

## Industry reference

OSC bundle timetags, NTP/PTP offset filtering, Croquet/Multisynq synchronized time.

## Resolution

Landed protocol-first (mirrors task 76504). Scheduling uses **receiver-side
hold** (OSC timetag semantics): the server forwards a scheduled frame
immediately and each receiver holds it locally until `clock.now() >= execAt`.
Server-side dispatch was rejected — per-client network jitter would re-introduce
the skew `execAt` exists to remove.

Delivered `protocol/spec/starfish-v0.1.md` changes:

- New optional header field `execAt` (§4.6) + added to reserved fields (§4.9).
- `execAt` preservation noted for `topic/publish` (§8.3, with a scheduled-cue
  example), `message/send` (§9.1), and `session/broadcast` (§10).
- §22 Clock Sync rewritten: §22.1 filtered minimum-RTT offset estimation
  (replacing plain median), §22.2 drift-rate estimation + uncertainty bound,
  §22.3 Scheduled Delivery (`execAt`) semantics. Optional four-timestamp
  `serverRecvTime`/`serverSendTime` in the `clock/sync` response.
- §24 SDK reference: `execAt` option on `publish`/`send`/`broadcast`, plus
  `clock.error`.

Follow-up implementation tasks created (all depend on this task, phase `mvp`):

- Servers (preserve `execAt` on delivery): `01kz1qqa4` (TS), `01kz1qqa8`
  (Python), `01kz1qqab` (Go)
- SDKs (receiver-side scheduler + hardened clock sync): `01kz1qqae` (TS),
  `01kz1qqah` (Go), `01kz1qqam` (Python), `01kz1qqap` (Swift), `01kz1qqas`
  (JVM/Kotlin)
- Tests: `01kz1qqaw` (synchronized scheduled delivery, integration)

---
Source: https://github.com/driangle/starfish/issues/19
