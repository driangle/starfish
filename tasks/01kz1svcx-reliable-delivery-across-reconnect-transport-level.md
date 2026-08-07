---
id: "01kz1svcx"
title: "Reliable delivery across reconnect: transport-level replay/ARQ window + gap surfacing"
status: pending
priority: medium
effort: large
phase: mvp-follow-up
dependencies: []
tags: ["enhancement", "reliability"]
touches: ["protocol", "sdk/typescript", "sdk/python", "sdk/golang", "sdk/swift", "sdk/jvm", "server/typescript", "server/golang", "server/python"]
created_at: 2026-08-02
---

# Reliable delivery across reconnect: transport-level replay/ARQ window + gap surfacing

## Objective

Make `reliability: "reliable"` (§5.1) actually survive a reconnect, rather than
only documenting the boundary. This is **Option 1** from the original issue
(#5 / task `76521`); the MVP slice — documenting that `reliable` is
connection-scoped (§5.3) — already landed. This task builds the mechanism.

The 802.11 block-ack / ARQ model is the reference: a replay window per lane so
frames in flight during a disconnect are renumbered, gap-detected, and replayed
on resume instead of silently lost.

## Context

- Today there are **no sequence numbers, retransmission buffer, or replay
  window** anywhere in the SDKs/servers; reliability is inherited from the
  underlying TCP/WebSocket connection and terminates at the connection boundary
  (now stated in spec §5.3).
- `requireAck` (§19) is an end-to-end application signal only — it has no gap
  detection and triggers no retransmission.
- Pairs naturally with **buffered delivery during the resume window** (the
  server holds in-flight frames for `resumeTimeout` and replays them on resume,
  §3.3). That server-side mailbox half is task `76520`; this task is the
  transport replay/ARQ half. Design the two together — they are the two halves
  of "reliable survives disconnect."

## Tasks

- [ ] Design per-lane sequence numbers and a bounded replay/ARQ window; specify
      the wire additions in §5 / §3.3 (envelope impact, bounds, interaction with
      `reliability: "latest"` conflation and with `ttl`).
- [ ] Define resume-time gap detection and replay ordering relative to the join
      snapshot (§6.5) and retained values (§8.4).
- [ ] Decide the app-facing surface: at minimum, a "possible gap after resume"
      signal when the window is exceeded; ideally gap-free replay within bounds.
- [ ] Implement server send-path buffering + replay and client-side
      sequence/gap handling; fan out across servers and all SDKs.
- [ ] Integration tests: frames in flight across a forced reconnect are replayed
      in order within the window, and the gap signal fires when the window is
      exceeded.
- [ ] Update §5.3 to point at the now-specified mechanism.

## Acceptance Criteria

- `reliable` frames sent while a connection is down are replayed in order after
  resume, within a documented bounded window, across servers and all SDKs.
- When the window is exceeded, the application receives an explicit gap signal
  rather than silent loss.
- Behavior is consistent with `latest` conflation, `ttl`, retained values, and
  the join snapshot.
