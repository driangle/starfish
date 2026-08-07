---
id: "76510"
title: "Support dynamic role promotion for elastic mesh→SFU scaling"
status: pending
dependencies: ["76517"]
tags: []
touches: ["protocol"]
sync_source: github
external_id: "16"
phase: critical-feedback
---

## Context

Drawn from **Thread**, where devices auto-promote (End Device → Router → Leader) based on network need, with no manual configuration.

## Current state

- Starfish roles are static strings, with a manual `matchmaker` role for delegated pools (§7).
- The media plane is **mesh-only today**; an SFU is designed-for but not built (§18.7), and `welcome.media.sfu` is always `null`.
- The mesh→SFU decision is effectively a static per-Project choice, and mesh has a fan-out ceiling.

## Proposal

- Treat the mesh→SFU transition as a **role-promotion problem**: a session that outgrows mesh's fan-out ceiling should elastically promote a client to relay — or spin up an SFU — the way a Thread REED promotes to Router when the mesh needs it.
- This directly targets the media plane's known scaling wall.

## Notes

Complements the media-plane RFC (`protocol/rfcs/0001-realtime-media.md`). Scope here is the *elasticity/promotion* mechanism, not the SFU implementation itself.

---
Source: https://github.com/driangle/starfish/issues/16
