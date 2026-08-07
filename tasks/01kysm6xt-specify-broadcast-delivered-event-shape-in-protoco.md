---
id: "01kysm6xt"
title: "Specify broadcast delivered-event shape in protocol spec"
status: completed
priority: medium
effort: small
phase: mvp
dependencies: []
tags: ["protocol", "spec", "docs"]
touches: ["protocol"]
created_at: 2026-07-30
completed_at: 2026-07-30
---

# Specify broadcast delivered-event shape in protocol spec

## Objective

The protocol spec (`protocol/spec/starfish-v0.1.md`) defines the `session/broadcast`
**request** (§10) but never defines the shape of the event delivered to recipients,
and the server→client event table (§23.1) has no broadcast row. Every other relayed
message (`topic/publish`→`topic/message`, `message/send`→`message/message`) has its
delivered shape and type-rewriting spelled out; broadcast is the one gap.

This forces implementers of a new server or SDK to reverse-engineer the delivered
form from existing server source. The two reference servers already agree on the
shape, so this task **codifies the existing de-facto contract into the spec** — it
is a documentation/normative-clarification task, not a behavior change.

The de-facto delivered shape (confirmed in both servers) is a `kind: "event"` frame
that keeps the `session/broadcast` resource/method (it is NOT rewritten to
`message/message`), with the server adding `from` and retaining `session`, payload
passed through unchanged:

```json
{
  "header": {
    "id": "<original request id>",
    "resource": "session",
    "method": "broadcast",
    "kind": "event",
    "session": "room1",
    "from": "client_a7f3"
  },
  "payload": { "...": "..." }
}
```

Sender is excluded by default; `delivery.includeSelf: true` includes the sender.
References: `servers/golang/starfish/handler_messaging.go` (`handleSessionBroadcast`)
and `servers/typescript/src/handler_messaging.ts` both deliver this shape; the
TypeScript SDK surfaces broadcasts via `events$` (not `messages$`) accordingly.

## Tasks

- [x] Add a "delivered event" example to §10 (broadcast) mirroring the request/
      delivered pairs used for `topic/publish` (§8.3) and `message/send` (§9.1),
      stating explicitly that resource/method are NOT rewritten (unlike send/publish)
- [x] Add a `session` / `broadcast` row to the server→client event table in §23.1
- [x] State the `from` is server-set and `includeSelf` semantics in the delivered
      description, consistent with §25.3 and §5
- [x] Cross-check the Go and TypeScript servers match the documented shape (they do
      today); note any divergence as a server bug to fix separately
      — DIVERGENCE FOUND: TS server regenerates the delivered event `id` instead of
      preserving the request `id` (Go preserves it, matching §8.3/§9.1). Filed as
      follow-up task `01kysnexw`. The `resource`/`method`/`kind`/`from`/`session`/
      `payload` shape matches both servers.
- [x] Confirm SDKs surface broadcasts consistently (TS/JVM route them through the
      general event stream, not the direct-message stream) — adjust spec §24 wording
      if it implies otherwise. Confirmed: both TS `messages$` and JVM `messages`
      filter strictly on `message/message`, so `session/broadcast` events flow through
      `events$`/`events()`. §24 already says "direct messages"; no change needed.
      (Note: JVM `Messaging.kt` doc-comment saying broadcasts appear in `messages`
      is inaccurate but is SDK source, out of scope for this spec task.)

## Acceptance Criteria

- §10 shows the delivered broadcast event JSON and its type-rewriting rules (or the
  explicit absence of rewriting), matching the §8.3/§9.1 style
- §23.1 event table includes the `session/broadcast` event
- The documented shape matches both reference servers' actual output
- An implementer can build a conformant broadcast producer/consumer from the spec
  alone, without reading server source
