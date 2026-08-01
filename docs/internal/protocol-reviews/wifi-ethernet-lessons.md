# Protocol Review — Lessons from WiFi + Ethernet

_Reviewed: 2026-08-01 · Scope: `protocol/spec/starfish-v0.1.md` (v0.1) · Lens: the
two most battle-tested link-layer protocols, Ethernet (802.3) and WiFi (802.11)._

## The mental model: Starfish is a link layer for rooms

Ethernet and WiFi both solve the same shape of problem: get frames between
stations sharing a medium, through a coordinator, under partial failure. Starfish
is doing that one layer up — sessions are the shared medium, the server is the
AP/switch, `clientId` is the MAC / association ID, and the frame envelope (§4) is
the Ethernet frame. The correspondence is tight enough that the places where
Starfish *diverges* from what those protocols learned the hard way are exactly
where the useful lessons are.

This document captures the full review. The actionable items are also filed as
individual GitHub issues (linked inline).

---

## What Starfish already got right

These are not accidents and are worth naming so they don't regress.

- **Scope is pinned at the port, not carried in the frame.** §3.5.1 fixes the
  Project once at handshake and forbids it as a per-message field — "a client
  cannot reach another Project by altering a message field." This is precisely
  the 802.1Q VLAN security rule: a switch trusts the *port's* VLAN assignment,
  never a host-supplied tag on an untrusted access port. Projects and sessions
  are broadcast domains, and Starfish partitions them the way a switch does.
- **Frame classes match WiFi's.** 802.11 splits management / control / data
  frames; Starfish's control-plane vs data-plane split (§26) and the three
  DataChannel lanes (§15: `control` = ordered-reliable, `stream` =
  unordered / `maxRetransmits: 0`, `state` = ordered-reliable) are the same
  instinct — reliable management, lossy-fast data. "WebSocket provides
  correctness / WebRTC provides speed" (Design Principles §30.2–30.3) is the
  wired-backbone-plus-lossy-radio split.
- **Capability negotiation exists.** Version negotiation (§3.2) and
  `welcome.media.modes` (§18.5) mirror Ethernet autonegotiation and WiFi beacon
  capability advertisement.

---

## The gaps those protocols would flag

### 1. No flow control or backpressure

**→ [Issue: Add a flow-control / backpressure signal to the data plane](https://github.com/driangle/starfish/issues/4)**

Ethernet has PAUSE frames (802.3x) and priority flow control; WiFi throttles
implicitly through medium contention and block-ack windows. Starfish has none:
every `delivery` field is explicitly a hint (§5), presence gets a fixed 20 Hz
throttle (§11.3), and that's the entire story. A protocol whose job is 60 fps
cursors, sensor streams, and media (§2.1) has no way for a drowning subscriber or
an overloaded server to say "slow down." When the WebSocket send buffer backs up,
the spec is silent — the implication is unbounded buffering until something
fails. **Borrow a credit or PAUSE signal**, and define the drop policy when it is
exceeded.

### 2. "Reliable" isn't defined across a reconnect

**→ [Issue: Define what `reliability: "reliable"` guarantees across a reconnect](https://github.com/driangle/starfish/issues/5)**

802.11 ACKs every unicast frame and retransmits on loss; block-ack batches that
efficiently. Starfish's `requireAck` (§19) is an *end-to-end application signal*
with no sequence numbers, no gap detection, and no defined retransmission. So
`reliability: "reliable"` (§5.1) actually means "as reliable as the underlying
WebSocket/TCP connection, and no more." The moment resume (§3.3) engages, that
guarantee has a hole: frames in flight during the disconnect are gone, and
nothing renumbers or replays them. Either **add per-lane sequence numbers + a
replay/ARQ window** (the block-ack model), or **state plainly** that reliability
terminates at the connection boundary.

### 3. Resume preserves *state* but not *buffered messages*

**→ [Issue: Buffer undelivered messages for a reconnecting client during the resume window](https://github.com/driangle/starfish/issues/6)**

This is the sharpest single borrow. In 802.11 power-save, a station sleeps, the AP
*buffers its frames*, flags them via the TIM/DTIM in beacons, and delivers on
wake. Starfish's resume window (§3.3) holds memberships, subscriptions, and
presence for `resumeTimeout` — but says nothing about messages addressed to the
temporarily-offline client. A `critical`, `reliable`, `requireAck` direct message
sent during the resume window appears to just vanish. **Buffer undelivered
reliable / high-priority frames for the resume window and flush them on resume**,
exactly like an AP's power-save queue. You already hold the client's slot open;
hold its mailbox too. `ttl` (§5.2) gives the natural eviction rule.

### 4. Roaming stops at one AP — no 802.11r for multi-server

**→ [Issue: Make resume state/token portable across server nodes](https://github.com/driangle/starfish/issues/7)**

Resume works because it is the same server holding the token and state. WiFi
solved the harder version: a station roams between APs and *reassociates*, and
802.11r (Fast BSS Transition) pre-distributes keys/context so the handoff is
milliseconds, not a full re-auth. Starfish has no inter-server story — a client
whose server dies, or that needs to move to a less-loaded node, must do a cold
fresh handshake and re-join everything (§3.3), with RTC peers invalidated on top.
If Starfish ever scales horizontally, **the `resumeToken` should be portable
across nodes** (replicated resume state, or a signed token any node can honor) —
the 802.11r "context follows you to the next AP" model.

---

## Smaller borrows

### 5. Priority needs a mechanism, not just a label

**→ [Issue: Back the `priority` field with a real queueing / drop model](https://github.com/driangle/starfish/issues/8)**

§5.2's `low`/`normal`/`high`/`critical` is a best-effort hint with no queueing
model. WiFi's WMM / 802.11e defines four access categories, each with distinct
contention/backoff parameters — priority with teeth; Ethernet has 802.1p mapped
to switch priority queues. Give Starfish priority actual per-class queues and a
defined drop-under-load order (drop `low` before `critical`), tied to TTL.
Otherwise the field is decorative.

### 6. Beacons are periodic; `welcome` is one-shot

**→ [Issue: Allow mid-session re-advertisement of server capabilities](https://github.com/driangle/starfish/issues/9)**

An AP re-advertises capabilities continuously, so late joiners and *mid-session
capability changes* are visible. Starfish advertises `media`,
`heartbeatInterval`, and `iceServers` once in the welcome (§3.1). If an SFU comes
online mid-session (§18.6) or ICE servers rotate, there is no re-advertisement
channel. A lightweight periodic/`event` capability refresh would cover it.

### 7. Backward-learning forwarding tables vs. hand-maintained maps

_(observation, not filed — the current design is defensible)_

An Ethernet switch *learns* MAC→port by observing source addresses — zero
configuration. Starfish's subscription map (§17) plus publisher-interest
registration (§17.2, §18.7) is a forwarding table maintained by explicit
signaling. Explicit is a defensible choice here — subscription authority must stay
server-side for security — but it is worth recognizing that §17.2 hand-solves a
problem switches solve by observation, and that the eventual-consistency +
receiver-validation rules (§17) are the same "flood-and-let-the-receiver-filter"
posture a switch takes on unknown-unicast.

### 8. Framing overhead

_(observation, not filed — §28 already defers this by design)_

Ethernet and WiFi are bit-packed to the byte. The `stream` lane (§15.2) carrying
pose/sensor data at 60 fps in JSON is the one place that hurts, and §28 already
defers binary. When it is picked up, the link-layer lesson is: compact framing
matters *only* on the high-frequency lane — leave control/management verbose and
readable.

---

## The one-line version

Starfish has already learned WiFi/Ethernet's *structural* lessons (pin scope at
the port, split reliable-management from lossy-fast-data, negotiate
capabilities). What it hasn't yet borrowed are their *survival-under-load and
under-failure* lessons: **flow control (PAUSE), a real definition of reliability
with retransmit (block-ACK), buffered delivery for a sleeping/reconnecting peer
(power-save TIM), and context that follows a client across nodes (802.11r
roaming).** Those four are where a lossy-medium protocol earns its reliability,
and they're exactly the four Starfish currently leaves as "hints" or leaves
unsaid.
