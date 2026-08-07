---
id: "76520"
title: "Buffer undelivered messages for a reconnecting client during the resume window"
status: pending
dependencies: ["76521"]
tags: ["enhancement"]
touches: ["protocol"]
sync_source: github
external_id: "6"
phase: mvp-follow-up
---

## Summary

The resume window (§3.3) preserves a disconnected client's *state* but not the *messages* addressed to it while offline. A `critical`-priority, `reliable`, `requireAck` direct message sent to a client during its resume window currently just vanishes.

## Current state

- On disconnect the server holds session/pool memberships, topic subscriptions, and presence for `resumeTimeout` (default 30 s), and peers see the client as *temporarily offline* rather than gone (§3.3; server `ResumeRegistry`).
- Nothing in the spec or the server implementations queues frames destined for that client. There is no mailbox — only a state snapshot.

## Lesson from WiFi / Ethernet

802.11 power-save mode is the direct analogue: a station sleeps, the AP **buffers its frames**, flags them via the TIM/DTIM in beacons, and delivers them on wake. Starfish already holds the client's slot open — it should hold the client's mailbox too.

## Proposed direction

- During the resume window, buffer undelivered **reliable / high-priority** frames destined for the offline client and flush them on successful resume (§3.3).
- Use `ttl` (§5.2) as the natural eviction rule — drop buffered frames whose TTL expired before resume.
- Bound the buffer (count/bytes) and define the overflow behavior; this is the one place the ephemeral server holds per-client queued data, so the bound matters.

## Related

Complements defining reliability across a reconnect — a replay/ARQ window and a
resume mailbox are the two halves of "reliable survives disconnect." This task is
the **server-side mailbox** half; the **transport replay/ARQ window** half is
`01kz1svcx`. Design the two together. The MVP-critical documentation of the
reliability boundary (spec §5.3) already landed under `76521`.

---
Source: https://github.com/driangle/starfish/issues/6
