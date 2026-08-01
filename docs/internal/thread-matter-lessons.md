# What Starfish Can Learn from Thread + Matter

> An internal design note. Thread and Matter are **not** realtime/multiplayer competitors —
> they are an IoT networking stack — so they don't belong in
> [competing-software](./competing-software/index.md). But they are the closest mature analog
> to what Starfish is *trying to be*, and studying them surfaces concrete, actionable gaps.
> Each actionable lesson below is tracked as a GitHub issue (linked inline).

## Why the comparison is apt

Thread and Matter teach different things, at different layers:

- **Matter** is an application/data-model layer that runs identically over Thread, Wi-Fi, and
  Ethernet. Its entire reason to exist is *"one logical model, many transports, provably
  interoperable"* — which is precisely Starfish's stated goal (spec §1: "one canonical message
  envelope across all transports"). Matter is the closest thing to a mature version of
  Starfish's **design**.
- **Thread** is a self-healing IPv6 mesh with no single point of failure, dynamic device
  roles, and partition/merge semantics. Starfish today has exactly one authoritative server —
  a hard single point of failure — so Thread is the closest thing to what Starfish's
  **resilience** could become, especially for the "installations / distributed artworks" use
  case the README advertises.

The lessons are ordered by how directly they hit a real gap in Starfish today.

## Summary

| # | Lesson | Source | Issue |
|---|--------|--------|-------|
| 1 | Canonical machine-readable schema + codegen SDK types | Matter | [#10](https://github.com/driangle/starfish/issues/10) |
| 2 | Separate the logical model from the wire encoding (compact binary) | Matter (TLV) | [#11](https://github.com/driangle/starfish/issues/11) |
| 3 | Identity-scoped capability/ACL model for topics, data, media | Matter | [#12](https://github.com/driangle/starfish/issues/12) |
| 4 | Commissioning as a single first-class secure join flow | Matter | [#13](https://github.com/driangle/starfish/issues/13) |
| 5 | Formalize the subscription reporting contract (rate bounds + version filters) | Matter | [#14](https://github.com/driangle/starfish/issues/14) |
| 6 | Resilience against server loss: mesh fallback + partition/merge | Thread | [#15](https://github.com/driangle/starfish/issues/15) |
| 7 | Dynamic role promotion for elastic mesh→SFU scaling | Thread | [#16](https://github.com/driangle/starfish/issues/16) |

---

## 1. A machine-readable data model, not prose + hand-mirrored types (Matter)

Tracked in [#10](https://github.com/driangle/starfish/issues/10).

Starfish's single biggest concrete gap: `protocol/schema/` contains only `.gitkeep`. The wire
contract lives entirely in the spec's prose (`protocol/spec/starfish-v0.1.md`) and in
`sdks/typescript/src/types.ts`, and it's *already drifting* — the spec's envelope shows
`v?: 2` while SDKs pin `v?: 1`, `ServerErrorCode` is mirrored by hand across five SDKs, and
RTC/media only exist in TypeScript.

Matter defines its entire data model (Node → Endpoint → Cluster → Attribute/Command/Event) in
machine-readable schema and *generates* the per-platform code from it. That's precisely why a
Matter device and controller written by different vendors interoperate.

**Lesson:** promote the envelope, the `resource`/`method` vocabulary (§4.3),
`DeliveryOptions`, and the ~30 `ServerErrorCode`s into one canonical schema (JSON Schema or a
tiny IDL) and codegen the TS/Go/Python/Swift/JVM types from it. With five SDKs and a "breaking
changes are fine" mandate, a single source of truth is the only thing that keeps them from
silently diverging — which they already are.

## 2. Separate the logical model from the wire encoding (Matter's TLV)

Tracked in [#11](https://github.com/driangle/starfish/issues/11).

Starfish is "JSON-first, binary deferred" (§28), with only a `binary-ref` URL workaround. But
the RTC `starfish.stream` lane (§15) exists specifically for 60fps pose/cursor/sensor data —
the one place JSON's overhead genuinely hurts.

Matter solves this cleanly: the *logical* data model is fixed, but the wire encoding is
**TLV** (Tag-Length-Value) — compact binary — with a defined, lossless mapping to/from a JSON
representation for debugging. Same model, two encodings.

**Lesson:** don't treat "binary" as a future replacement for JSON. Define the model
abstractly (see #1), keep JSON as the debuggable/browser default, and add a compact binary
encoding for the high-frequency `stream`/`latest` lanes. This is a much better answer than
`binary-ref` for the streams Starfish is actually optimizing for.

## 3. Security and identity as foundational, not an opaque optional envelope (Matter)

Tracked in [#12](https://github.com/driangle/starfish/issues/12).

Today Starfish auth is optional, opaque (`auth.type`, only `"none"` reserved), and
TLS-delegated; authorization is coarse ("any client joined to a session may message within
it," §25); and mesh media authorization is enforced *by the publishing client* — the spec
admits it's "only as strong as that client" (§18.8). That's a real trust hole.

Matter never trusts the transport or the peer: every operational session is mutually
authenticated (CASE), and access is governed by a per-fabric **ACL** with graded privileges
(View/Operate/Manage/Administer) scoped to specific clusters/endpoints.

**Lesson — and take it selectively.** You do *not* want Matter's manufacturing PKI (device
attestation certs, the compliance ledger) for browser art sketches; that would destroy the
zero-config, permissive-by-default ethos Starfish deliberately keeps (§3.5.2). What transfers
is the **capability/ACL model bound to identity**: "who may publish to *this* topic," "who may
write *this* data key," "who is in the audience for *this* media stream" — enforced
server-side, replacing today's trust-the-client mesh check. That single idea closes the §18.8
gap without adding certificates.

Also concretely: Starfish's documented `shared-secret` auth does a plaintext constant-time
compare (§3.4.5). Matter's commissioning uses **SPAKE2+** (a PAKE) so a short
human-transferable secret establishes a session *without ever sending the secret*. If Starfish
wants a shared-secret mode, a PAKE is the right shape — same ergonomics, no secret on the wire.

## 4. Commissioning as one designed, low-friction, secure flow (Matter)

Tracked in [#13](https://github.com/driangle/starfish/issues/13).

Starfish's `joinProject(project, {policy, attributes})` + control-plane provisioning (§26) is
genuinely a fabric/commissioning analog, and it's a good start. Matter's onboarding is worth
studying as the mature version: a single onboarding payload (QR/setup code carrying
discriminator + passcode) drives a standardized handshake (PASE → operational certs → CASE).
The "under 5 minutes, works across ecosystems" experience is a *specified product goal*, not
an afterthought.

**Lesson:** keep pushing `joinProject` toward being the one blessed, secure, ergonomic entry
primitive — a client should go from "a short join credential" to "in the matched session with
the right permissions" in one specified step, with the PAKE from #3 underneath. Don't let raw
`hello`/`pool.enter`/`session.join` sequencing be the path most people are expected to
hand-write.

## 5. Formalize the subscription reporting contract (Matter)

Tracked in [#14](https://github.com/driangle/starfish/issues/14).

Starfish already has the *ingredients*: the `latest` coalescing tier (§5), ~20Hz presence
throttle (§11), and `expectedVersion` optimistic concurrency with a monotonic per-key
`version` on shared data (§12). But throttling is one-directional server policy, and
subscriptions don't negotiate rates.

Matter's subscription model makes this a two-sided contract: the subscriber declares
**MinIntervalFloor** (anti-flood) and **MaxIntervalCeiling** (liveness/keepalive), and
**data-version filters** let a re-subscribe skip anything unchanged.

**Lesson:** let `topic/subscribe` (and presence subscriptions) carry rate bounds instead of
leaving throttling to server policy, and reuse the `version` you *already* stamp on data keys
as a subscription filter — so a resume/resubscribe (§3.3) doesn't redeliver unchanged state.
Both are small additions on top of primitives Starfish already has.

## 6. Resilience: stop being a single point of failure (Thread)

Tracked in [#15](https://github.com/driangle/starfish/issues/15).

This is Thread's headline idea and Starfish's structural weakness. One authoritative server
coordinates everything; on disconnect it holds state for `resumeTimeout` then destroys it
(§3.3), and the WebRTC mesh — which could keep peers talking through a server blip — is
*always torn down on disconnect* and never carries control traffic (§13).

Thread has no single point of failure: routers self-heal around a dead node, leadership
re-elects, and a split mesh forms independent partitions (each with its own leader) that
**merge** on reconnect.

**Lessons, two of them:**

- **Let the mesh be a real fallback path.** For an "installation / distributed artwork" where
  the venue's uplink flaps, the P2P DataChannels are right there. Designing so the mesh can
  carry at least presence/direct messages through a coordinator blip (rather than mandatory
  teardown) is the single most Thread-like improvement available.
- **Add partition/merge semantics.** Starfish has none. What happens to a session when half
  the clients drop onto a different network and rejoin? Thread's answer (partition IDs,
  deterministic merge) is the model. Even a modest version — reconcile shared-data versions on
  rejoin, decide broadcast-during-partition behavior — would make the distributed use cases it
  advertises actually robust.

## 7. Roles that promote themselves under load (Thread)

Tracked in [#16](https://github.com/driangle/starfish/issues/16).

Thread devices auto-promote (End Device → Router → Leader) based on network need, no manual
config. Starfish roles are static strings, with a manual `matchmaker` role for delegated pools
(§7) and a future SFU that's designed-for but not built (§18.7, mesh-only today).

**Lesson:** the mesh→SFU transition is exactly a role-promotion problem. Rather than a static
per-Project choice, a session that outgrows mesh's fan-out ceiling could elastically promote a
client to relay — or spin up an SFU — the way a Thread REED promotes to Router when the mesh
needs it. This directly targets the media plane's known scaling wall.

---

## What *not* to copy

- **Matter's manufacturing PKI / certification regime** (device attestation certs, the
  Distributed Compliance Ledger, a compliance test program). It's the right call for shipping
  hardware; it's antithetical to Starfish's permissive, zero-config, "breaking changes are
  fine" stance. Take CASE/PASE-style *session establishment* and ACLs, leave the certification
  bureaucracy.
- **Thread's physical layer** — 802.15.4, 6LoWPAN header compression, radio duty-cycling,
  sleepy-end-device polling. Starfish runs browsers on mains power over WebSocket; none of the
  low-power machinery applies. (The one adjacent idea that *does* — small/efficient framing —
  is already captured as TLV in #2.)

## The through-line

Matter shows Starfish how to make "transport-neutral" *real* — a single machine-readable
model, an encoding that's cheap when it needs to be, and identity-scoped permissions instead
of trust-the-client. Thread shows it how to stop being one server away from total failure.

The top three to act on first:

1. **[#10](https://github.com/driangle/starfish/issues/10) — canonical schema + codegen**, because five SDKs are already drifting.
2. **[#12](https://github.com/driangle/starfish/issues/12) — identity-scoped ACLs**, because it closes the admitted §18.8 mesh-trust hole.
3. **[#15](https://github.com/driangle/starfish/issues/15) — mesh fallback + partition semantics**, because the "distributed artwork" use case is currently a single point of failure.

## Soft dependencies

- #11 (encoding) builds on #10 (the abstract model it encodes).
- #13 (commissioning) builds on the PAKE/identity work in #12.
