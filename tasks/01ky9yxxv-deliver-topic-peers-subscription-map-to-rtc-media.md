---
id: "01ky9yxxv"
title: "Deliver topic/peers subscription map to RTC/media publishers"
status: completed
priority: high
effort: medium
phase: mvp
dependencies: []
tags: ["protocol", "server", "webrtc", "media", "topics"]
touches: ["protocol", "server/golang", "server/typescript", "sdk/typescript", "docs"]
created_at: 2026-07-24
completed_at: 2026-07-24
---

# Deliver topic/peers subscription map to RTC/media publishers

## Objective

Topic-scoped RTC/media routing is broken for any client that publishes without
also subscribing. The spec says the server pushes the subscriber map to
**publishers**, who then deliver to the listed peers (§17 steps 3–4; §18.3: "The
server pushes the updated subscriber list to publishers via the existing
`topic/peers` event"). But the server has no concept of a publisher: `sendTopicPeers`
(`servers/golang/starfish/handler_topic.go`) delivers `topic/peers` only to
`GetSubscribers(topic)`. So a client that calls `media.share(stream, { topic })`
(or publishes data over RTC on a topic) but is not itself subscribed never receives
the subscriber map — `MediaPublisher.resolveTargets` reads an empty
`topicSubscribers` set and the stream reaches no one.

Today the only workaround is having the publisher also subscribe to its own topic,
which is a documented foot-gun (see the caveat in `docs/reference/media.md` and the
comment in `examples/typescript/src/media-sharing.ts` from `01ky9ne6g`).

**Chosen design — lightweight publisher-interest registration (protocol-first).**
A client registers *sender* intent for a topic; the server maintains a per-topic
**publisher set** distinct from the **subscriber set** and delivers `topic/peers` to
`subscribers ∪ publishers`. Tracks/payloads still flow only to subscribers. This
keeps publish-intent and receive-intent separate (a broadcaster is not forced to
receive peers' streams — avoids the mesh fan-out foot-gun, §18.7) and is SFU-forward:
an SFU already separates ingest (publishers) from egress (subscribers), so the
topology switch needs no new concept (§18.6 seam #4).

Rejected alternatives: **auto-subscribe the publisher** (pollutes the subscriber
list — other publishers would send to it and it would receive unwanted streams);
**broadcast `topic/peers` to the whole session** (leaks the subscription graph and
adds traffic) — acceptable only as a temporary mesh-only stopgap, noted below.

This is protocol-first per project convention: land the spec change, then
implement across servers and SDKs. See [[scope-large-tasks-protocol-first]].

## Tasks

- [x] **Protocol:** amend §17 (Topic Routing over RTC) and §18.3 to define
      publisher-interest registration and specify that `topic/peers` is delivered to
      `subscribers ∪ publishers`, while tracks/payloads reach only subscribers.
      Chose the wire shape: a **dedicated `topic/register` / `topic/unregister`
      request** (§17.2) — keeps publish-intent separate from receive-intent; additive,
      no envelope change.
- [x] **Go server:** track a per-topic publisher set (`Session.publishers` +
      `Register`/`Unregister`/`GetTopicRecipients`); register/unregister handlers;
      `sendTopicPeers` delivers to `GetTopicRecipients`; clean up on
      unregister/leave/disconnect (`RemoveClient`, `removeClientFromSession`).
- [x] **TypeScript server:** mirror the same publisher-set handling
      (`Session.publishers`, `handleTopicRegister`/`handleTopicUnregister`).
- [x] **TypeScript SDK:** register sender intent on `media.share(stream, { topic })`
      and withdraw it on `Publication.stop()` / unshare via a dedicated
      `TopicRegistrar` (refcounted per topic), so a publisher receives `topic/peers`
      without having to subscribe.
- [x] **Docs cleanup:** removed the self-subscribe guidance from
      `docs/reference/media.md` (now documents auto-registration) and the explanatory
      comment + publisher self-subscribe in `examples/typescript/src/media-sharing.ts`.
- [x] Add tests: non-subscribed topic publisher receives the peers map (Go + TS
      server); a pure publisher does not receive published payloads on that topic;
      register/unregister lifecycle and leave-cleanup; SDK register/unregister frames.

## Acceptance Criteria

- A client that shares/publishes on a topic without subscribing receives the
  `topic/peers` map and delivers to current subscribers — no self-subscribe needed.
- A publisher that is not a subscriber does **not** receive other publishers'
  tracks/payloads on the same topic.
- Spec (§17 / §18.3) documents publisher registration and the
  `subscribers ∪ publishers` delivery rule; change is additive (no envelope bump).
- Go and TypeScript servers and the TypeScript SDK implement it, with tests.
- The `docs/reference/media.md` caveat and the example comment are removed.
- `taskmd validate` passes.

## Notes

- **Interim stopgap (only if a fix is needed before the protocol change lands):**
  have `sendTopicPeers` deliver to all session members instead of only subscribers.
  Unblocks topic-scoped media in the mesh but leaks the subscription graph and adds
  traffic; replace with the publisher-set design above.
