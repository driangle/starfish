---
id: "76518"
title: "Back the `priority` field with a real queueing / drop model"
status: pending
dependencies: []
tags: ["enhancement"]
touches: ["protocol"]
sync_source: github
external_id: "8"
phase: mvp-follow-up
---

## Summary

`header.priority` (`low` | `normal` | `high` | `critical`, §5.2) is currently a best-effort *label* with no defined mechanism — no per-priority queueing, no drop ordering under load. As specified it is effectively decorative.

## Current state

- §5.2 lists the four levels and TTL, but the only normative statement is that delivery values are "hints" honored "on a best-effort basis" (§5).
- No SDK or server implements differentiated scheduling by priority.

## Lesson from WiFi / Ethernet

WiFi's WMM / 802.11e defines four **access categories** (voice, video, best-effort, background), each with distinct contention/backoff parameters — priority with teeth. Ethernet has 802.1p (3-bit PCP) mapped to switch priority queues. In both, priority is backed by real differentiated queueing, not just a tag.

## Proposed direction

- Define per-priority queues and a **drop-under-load order** (shed `low` before `normal` before `high` before `critical`).
- Tie priority to TTL (§5.2): `critical` frames resist dropping; `low` frames are the first shed and the first to be considered stale.
- Specify the interaction with any future backpressure/flow-control window (filed separately) — priority is what decides *what* gets paused or dropped first.

## Scope

Spec change to §5.2 plus server send-path scheduling. Additive; no envelope change.

---
Source: https://github.com/driangle/starfish/issues/8
