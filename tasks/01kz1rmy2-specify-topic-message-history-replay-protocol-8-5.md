---
id: "01kz1rmy2"
title: "Specify topic message history/replay (protocol §8.5)"
status: pending
priority: low
effort: medium
phase: mvp-follow-up
dependencies: ["76508"]
tags: ["protocol", "topic", "history"]
touches: ["protocol"]
created_at: 2026-08-02
---

# Specify topic message history/replay (protocol §8.5)

## Objective

Fully specify bounded per-topic message history / replay (protocol §8.5),
currently reserved as an optional capability seam. Retained topics (§8.4) and the
join snapshot (§6.5) already landed; this fills in the deferred "last N / last T"
replay design.

## Tasks

- [ ] Define a `replay` option on `topic/subscribe` — `{ limit: N }` and/or
      `{ within: <ms> }` — and its interaction (both present, neither present)
- [ ] Define the replayed-message marker (`header.replay: true`), oldest-first
      ordering, and its position relative to the retained value and live messages
- [ ] Define `welcome.topics.history` bounds semantics
      (`{ maxMessages, maxAge }`) and behavior when a client requests more than
      the server retains
- [ ] Specify server buffering policy (bounded per-topic ring), payload-limit
      interaction (§27), and lifetime (destroyed with the session)
- [ ] Clarify the relationship to retained (§8.4): history is last-N, retention
      is last-1; a topic may have both
- [ ] Record it as an additive minor revision in §29 (no `v` bump)
- [ ] Create server + SDK + integration follow-up tasks (mirror the retained /
      snapshot fanout)

## Acceptance Criteria

- §8.5 fully specifies the replay request/response, the `header.replay` marker,
  and the `welcome.topics.history` capability.
- The design is consistent with retained topics (§8.4) and the existing
  subscribe flow (§8.1).

