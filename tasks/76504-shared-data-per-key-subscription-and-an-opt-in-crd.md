---
id: "76504"
title: "Shared data: per-key subscription and an opt-in CRDT value type"
status: pending
dependencies: []
tags: []
sync_source: github
external_id: "22"
phase: critical-feedback
---

## Problem

Shared data (§12) is a flat key-value store with coarse ops (`replace`/`merge`/`set.*`/`list.*`/`counter.add`), last-write-wins by default, with optimistic concurrency via `expectedVersion`. Two weaknesses for the "shared sketch state" creative use case:

1. **No subscription granularity.** `data/changed` (§12.4) fans out to **every** client in the session for **every** key. A client that cares about one key still receives all mutations.
2. **LWW thrashes for genuinely concurrent edits.** Whole-key LWW loses concurrent updates to shared text or a shared list; `expectedVersion` turns the loss into a retry loop rather than a merge.

## Proposal

- **Per-key subscription.** Let clients subscribe to specific keys (or key prefixes) so `data/changed` is delivered only to interested clients.
- **Opt-in CRDT value type.** For the one or two cases where LWW visibly breaks (shared text, a shared list/map with stable element ids), offer an **optional** CRDT-backed value type. This stays consistent with the project's stated non-goal of being a general CRDT engine — it is a per-key opt-in, not the default data model.

## Boundary

The project deliberately is "a protocol, not a CRDT library" (see competing-software analysis). The per-key subscription part is uncontroversial and should land regardless; the CRDT value type is explicitly optional and scoped to specific collaborative types.

## Industry reference

Yjs/Automerge (CRDT text/list/map), Liveblocks LiveList/LiveMap, Firebase/Firestore per-document listeners.

---
Source: https://github.com/driangle/starfish/issues/22
