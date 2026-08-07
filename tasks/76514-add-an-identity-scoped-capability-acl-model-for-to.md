---
id: "76514"
title: "Add an identity-scoped capability/ACL model for topics, data, and media"
status: pending
dependencies: []
tags: []
touches: ["protocol"]
sync_source: github
external_id: "12"
phase: mvp-follow-up
---

## Context

Drawn from **Matter's** security model: it never trusts the transport or the peer. Every operational session is mutually authenticated and access is governed by a per-fabric ACL with graded privileges scoped to specific clusters/endpoints.

## Current state

- Auth is optional and opaque (`auth.type`, only `"none"` reserved; §3.4), and delegated to TLS at the transport layer.
- Authorization is coarse: any client joined to a session may message within it (§25).
- Mesh media authorization is enforced **by the publishing client** — the spec itself admits it is "only as strong as that client" (§18.8). That is a real trust hole.
- The documented `shared-secret` auth does a plaintext constant-time compare (§3.4.5).

## Proposal

- Introduce a **capability/ACL model bound to identity**, enforced server-side: who may publish to *this* topic, who may write *this* data key, who is in the audience for *this* media stream. This directly closes the §18.8 mesh-trust gap without introducing certificates.
- For the shared-secret mode, adopt a **PAKE (e.g. SPAKE2+)** so a short human-transferable secret establishes a session without ever being sent on the wire — same ergonomics, no secret exposure.

## Notes

Take this **selectively**. Matter's manufacturing PKI (device attestation certs, the compliance ledger) is deliberately *not* wanted — it would destroy Starfish's zero-config, permissive-by-default ethos (§3.5.2). This issue is about identity-scoped permissions and session establishment only.

---
Source: https://github.com/driangle/starfish/issues/12
