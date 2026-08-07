---
id: "76519"
title: "Make resume state/token portable across server nodes (cross-node roaming)"
status: pending
dependencies: []
tags: ["enhancement"]
touches: ["protocol"]
sync_source: github
external_id: "7"
phase: mvp-follow-up
---

## Summary

Reconnection/resume works only against the same server node that issued the token. There is no story for a client whose server dies, or that needs to move to a less-loaded node — it must do a cold fresh handshake and re-join everything.

## Current state

- `resumeToken` + state are held by the single server that issued them (§3.3; server-side `ResumeRegistry`). A resume against any other node fails as "token invalid," yielding a fresh `clientId` and full re-join / re-subscribe.
- On top of that, "RTC peer connections are always invalidated on disconnect" (§3.3), so a move is doubly expensive.
- This blocks horizontal scaling: today the protocol is effectively single-server for continuity purposes.

## Lesson from WiFi / Ethernet

802.11 solved exactly this: a station roams between APs and **reassociates**, and 802.11r (Fast BSS Transition) pre-distributes keys/context so the handoff is milliseconds, not a full re-auth. The context follows you to the next AP.

## Proposed direction

- Make the `resumeToken` **portable**: either shared/replicated resume state across nodes, or a signed, self-describing token a client can present to any node to reconstruct its bindings.
- Specify what survives a cross-node resume (Project binding, session/pool memberships, subscriptions, presence) and what does not (RTC peers, already invalidated).
- Likely a larger design effort; filing to capture the requirement and the 802.11r reference model.

## Scope

Spec addition to §3.3 (Reconnection) plus a multi-node server architecture note. Depends on nothing else here but is the largest of the resume-related items.

---
Source: https://github.com/driangle/starfish/issues/7
