---
id: "76511"
title: "Add resilience against server loss: mesh fallback path and partition/merge semantics"
status: pending
dependencies: []
tags: []
touches: ["protocol"]
sync_source: github
external_id: "15"
phase: mvp-follow-up
---

## Context

Drawn from **Thread**, whose headline property is *no single point of failure*: routers self-heal around a dead node, leadership re-elects, and a split mesh forms independent partitions (each with its own leader) that deterministically **merge** on reconnect.

## Current state

This is Starfish's biggest structural weakness:

- One authoritative server coordinates everything. On disconnect it holds client state for `resumeTimeout`, then destroys it (§3.3).
- The WebRTC mesh — which could keep peers talking through a server blip — is **always torn down on disconnect** and never carries control traffic (§13).
- There are **no partition/merge semantics**: nothing defines what happens to a session when clients split across a network partition and later rejoin.

For the "installations / distributed artworks" use case the README advertises, this is a real gap.

## Proposal

Two related sub-parts:

1. **Mesh as a real fallback path.** Design so the P2P DataChannels can carry at least presence/direct messages through a coordinator blip, rather than mandatory teardown. This is the single most Thread-like improvement available.
2. **Partition/merge semantics.** Define behavior when clients split onto different networks and rejoin — reconcile shared-data `version`s on rejoin, and specify broadcast behavior during a partition. Even a modest version (partition IDs + deterministic merge, à la Thread) would make the distributed use cases robust.

## Notes

Thread's physical layer (802.15.4, 6LoWPAN, radio duty-cycling) does not apply — this is purely about the logical resilience model.

---
Source: https://github.com/driangle/starfish/issues/15
