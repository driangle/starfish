---
id: "76517"
title: "Allow mid-session re-advertisement of server capabilities"
status: pending
dependencies: []
tags: ["enhancement"]
touches: ["protocol"]
sync_source: github
external_id: "9"
phase: mvp-follow-up
---

## Summary

Server capabilities are advertised exactly once, in the `welcome` response (§3.1). There is no channel to re-advertise them if they change mid-session, so late capability changes are invisible to already-connected clients.

## Current state

- `heartbeatInterval`, `rtc.iceServers`, `auth`, and the `media` capability block (`modes`, `sfu`) are all delivered once in `server.welcome` (§3.1, §18.5).
- If an SFU comes online mid-session (the §18.6 forward-compat path explicitly anticipates enabling SFU later), or ICE servers rotate, connected clients have no way to learn about it short of reconnecting.

## Lesson from WiFi / Ethernet

An 802.11 AP re-advertises its capabilities continuously via **beacon frames**, so late joiners and mid-session capability changes are both visible. Starfish's `welcome` is a one-shot beacon.

## Proposed direction

- Add a lightweight server→client capability-refresh **event** (e.g. `client/capabilities` or reuse a `welcome`-shaped event) that re-sends the additive capability blocks when they change.
- Keep it additive: clients that ignore it fall back to their handshake-time values, exactly as today.
- Especially useful for the mesh→SFU transition (§18.6), which currently has no mid-session signal.

## Scope

Additive event; touches §3.1 and §18.5. No envelope change, no `v` bump.

---
Source: https://github.com/driangle/starfish/issues/9
