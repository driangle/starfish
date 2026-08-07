---
id: "76513"
title: "Make commissioning a single first-class, low-friction secure join flow"
status: pending
dependencies: ["76514"]
tags: []
touches: ["protocol"]
sync_source: github
external_id: "13"
phase: critical-feedback
---

## Context

Drawn from **Matter's commissioning**: a single onboarding payload (QR/setup code carrying discriminator + passcode) drives a standardized handshake (PASE → operational certs → CASE). "Under 5 minutes, works across ecosystems" is a *specified product goal*, not an afterthought.

## Current state

- `starfish.joinProject(project, {policy, attributes})` + control-plane provisioning (§26) is a genuine fabric/commissioning analog and a good start.
- But raw `hello` / `pool.enter` / `session.join` sequencing is still the underlying path many users would hand-write.

## Proposal

- Push `joinProject` toward being the one blessed, secure, ergonomic entry primitive: from "a short join credential" to "in the matched session with the right permissions" in one specified step.
- Underpin it with the PAKE-based session establishment tracked separately (identity/ACL issue), so the join credential is never exposed on the wire.

## Notes

Depends conceptually on the identity/ACL + PAKE work. The goal is ergonomics parity with Matter's commissioning experience, not adopting its certificate machinery.

---
Source: https://github.com/driangle/starfish/issues/13
