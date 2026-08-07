---
id: "76508"
title: "Late-join/reconnect state: retained (last-value) topics and a join-time state snapshot"
status: completed
dependencies: []
tags: []
touches: ["protocol"]
sync_source: github
external_id: "18"
phase: critical-feedback
completed_at: 2026-08-02
---

## Problem

Sessions are ephemeral and there is no "catch up" primitive. When a client joins (§6.2) it receives the **client list** but not:

- current topic values,
- a current shared-data snapshot (`data/get` only works if the client already knows the keys),
- current presence for existing peers.

For a show or installation running for hours where a projector joins late or reconnects mid-show, "what is the current lighting cue / current scene state?" is unanswerable from the protocol. Relatedly, `reliability: "latest"` (§5.1) promises "only the newest value matters," but nothing defines server-side conflation (a keyed last-value lane), so on the WS path every value still arrives and on the RTC stream channel nothing is retained.

## Proposal

1. **Retained (last-value) topics.** Optional per-topic flag so the server caches the last published value on a topic and delivers it immediately to a new subscriber. This gives `reliability: "latest"` real mechanics and mirrors MQTT retained messages / NATS last-value.
2. **Join snapshot.** The `session/join` response (or a follow-up event) carries current presence for all peers plus a shared-data snapshot (or a manifest of keys with versions). Pairs with the existing resume flow (§3.3), which today restores subscriptions but not values.
3. **Optional bounded message history** per topic (last N / last T) for replay.

## Scope / boundaries

- This is about **late joiners and value recovery**, distinct from buffering in-flight messages for a reconnecting client during the resume window (#6) and from the reliable-across-reconnect delivery question (#5). Keep those separate; this issue is retained state + snapshot-on-join.

## Industry reference

MQTT retained messages, NATS last-value / KV buckets, Ably rewind/history, presence sync-on-subscribe.

---
Source: https://github.com/driangle/starfish/issues/18
