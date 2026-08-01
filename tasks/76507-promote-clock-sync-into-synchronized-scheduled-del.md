---
id: "76507"
title: "Promote clock sync into synchronized scheduled delivery (timed cues)"
status: pending
dependencies: []
tags: []
sync_source: github
external_id: "19"
phase: critical-feedback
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

---
Source: https://github.com/driangle/starfish/issues/19
