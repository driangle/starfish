# Protocol Evaluation — Starfish v0.1

> An evaluation of the Starfish protocol (`protocol/spec/starfish-v0.1.md`, plus
> RFC 0001) against the project's stated goals — networked performance,
> multiplayer sketches, installations, live visuals, and distributed
> browser-based artworks — and against related industry technologies. It records
> both what the design gets right and where it is under-built, and links each
> actionable unit to a tracking issue.

## Overall assessment

Starfish is a well-designed protocol for its niche. The strengths below constrain
what "improvement" should mean — several of them are load-bearing and should not
be disturbed:

- **One envelope, two transports** with a clean `resource`/`method`/`kind`
  grammar (§4, §30.1) — easy to implement, debug, and reason about.
- **Handshake-scoped Projects** — scope is derived once at the handshake and
  never carried per-frame (§3.5.1). This is the correct security posture and
  avoids a whole class of scope-spoofing bugs.
- **Declarative media plane** with SFU seams reserved but not built
  (§18, RFC 0001). `share(stream, {session|to|topic})` lets mesh and a future
  SFU share one API with no application-code change — excellent
  forward-compatibility work.
- **Control-plane / data-plane split** (§26) and the implicit-vs-declared Project
  model give a real "zero-config locally, lock down in production" story.
- **Honest positioning** — the competing-software analysis correctly frames
  Starfish as *a protocol*, not a game engine or a CRDT library.

The protocol is solid. The items below are where it is under-built for its own
stated goals, and where the industry has moved since "WebSocket + optional
WebRTC-mesh" was the default design.

## Major improvements

Ordered by leverage. Each has a tracking issue.

### 1. Binary framing — un-defer it — [#11]

§28 is JSON-first and defers binary to "a future version," suggesting clients
send a *URL reference* for binary data. For the target workloads this is a
non-starter: 60 fps pose/skeleton data, point clouds, audio FFT bins, sensor
arrays, and canvas control data are the bread and butter of creative coding and
cannot round-trip through a CDN URL in realtime. Base64-in-JSON adds ~33%
overhead plus parse cost on the hottest path, and the RTC stream channel is only
16 KB (§15.2) — perfect for binary frames, wasted on JSON.

Direction: either a CBOR/MessagePack encoding of the existing envelope
(low-risk, keeps the `header`/`payload` model) or a compact binary stream-frame
for the hot path (numeric opcode for `resource`+`method`, negotiated topic ids,
raw binary payload). "Nothing is released" makes now the cheap moment.

Reference points: OSC (binary), MessagePack/CBOR, Colyseus fossil-delta schema
encoding, FlatBuffers/Protobuf. *Tracked in [#11].*

### 2. Add WebTransport (HTTP/3 / QUIC) as a first-class server transport — [#17]

The `delivery` QoS options (`reliability: "unreliable" | "latest"`,
`ordering: "unordered"` — §5, §16) are only physically realizable over WebRTC. A
single WebSocket is one ordered, reliable, head-of-line-blocked stream, so the
server **cannot** honor "unreliable" or "unordered" on it — those hints are
silently downgraded on the WS path.

That leaves WebRTC as the only low-latency lossy path, and Starfish's WebRTC is
P2P **mesh**, which does not scale past a handful of peers, needs STUN/TURN and
NAT traversal (venue, gallery, and corporate networks routinely block P2P — the
"installation" use case), and is invalidated on every reconnect (§3.3).

**WebTransport gives server-routed multiplexed streams plus unreliable datagrams
over one QUIC connection**, with built-in flow control, no NAT traversal, and no
per-peer fan-out. It makes the §16 delivery matrix actually enforceable
server-side for clients that can't or shouldn't do P2P. This is the single
biggest alignment-with-industry move available. *Tracked in [#17].*

### 3. Late-join / reconnect state: retained topics + join snapshot — [#18]

Sessions are ephemeral and there is no "catch up" primitive. On join (§6.2) a
client receives the client list but **not** current topic values, a shared-data
snapshot (`data/get` only works if the keys are already known), or peer presence.
For a show or installation running for hours where a projector joins late or
reconnects mid-show, "what is the current lighting cue / scene state?" is
unanswerable. Relatedly, `reliability: "latest"` (§5.1) promises "only the newest
value matters" but defines no server-side conflation, so it has no real
mechanics.

Proposal: retained (last-value) topics delivered immediately on subscribe; a
join-time state snapshot (presence + data manifest with versions); optional
bounded per-topic history. Distinct from the reconnect-buffer ([#6]) and
reliable-across-reconnect ([#5]) questions.

Reference points: MQTT retained messages, NATS last-value/KV, Ably rewind/history.
*Tracked in [#18].*

### 4. Promote clock sync into synchronized scheduled delivery — [#19]

Synchronized performance is a headline goal, yet clock sync (§22) is a bare
median-of-3 RTT offset, and coordinated timing exists only as SDK sugar
(`starfish.at(time, cb)`) with no protocol backing. Over jittery networks,
"everyone blackout **now**" fires at different wall-clock times per client; live
performance needs "everyone blackout at **T**."

Proposal: a protocol-level `header.execAt` (server-time) so a cue fires
simultaneously across clock-synced clients — the OSC-timetag idea made
first-class — plus stronger sync guidance (outlier rejection, drift-rate
estimation) so `clock.now()` is tight enough to trust.

Reference points: OSC bundle timetags, NTP/PTP offset filtering,
Croquet/Multisynq synchronized time. *Tracked in [#19].*

### 5. Hierarchical topics with wildcard subscriptions — [#20]

Topics (§8) are flat, exact-match strings. The domain has a decades-long
convention of hierarchical, pattern-matched addressing (OSC address patterns,
MQTT `+`/`#`, NATS `*`/`>`). This is especially relevant to the signal bridge,
which will map addresses like `sensors/glove-3/accel` and want
`subscribe("sensors/*/accel")`.

Proposal: a hierarchy separator and a wildcard subscription grammar
(single-segment + multi-segment), extending only the subscribe side; exact-match
stays the default. Low-cost, additive, and idiomatic to everyone arriving from
OSC/MQTT. *Tracked in [#20].*

## Smaller but real — correctness & robustness

### Version field inconsistency (defect) — [#21]

§4's envelope type declares `v?: 2`, but §3.1 examples, §4.4, and §29 all use
version `1` ("Current version: `1`"). Looks like a leftover from the
`v0.2 → v0.1` rollback. The type contradicts every example and would mislead
implementers generating types from the spec. Also state the doc-version vs
wire-version relationship explicitly. *Tracked in [#21].*

### Backpressure / flow control — [#4]

Presence has a 20 Hz throttle recommendation (§11.3), but topics and data have no
congestion signal, no server-side `slow_down`/rate-limit error, and no credit
scheme — a single client can flood a high-frequency topic. (WebTransport/QUIC
would provide flow control for free on that path.) *Tracked in [#4].*

### Shared data: per-key subscription + optional CRDT type — [#22]

`data/changed` (§12.4) fans out to every client in the session for every key
(no subscription granularity), and whole-key LWW thrashes for genuinely
concurrent edits. Proposal: per-key (or prefix) subscription — uncontroversial,
should land regardless — plus an **opt-in** CRDT-backed value type for the one or
two collaborative cases (shared text, shared list/map with stable ids) where LWW
visibly breaks. This respects the stated non-goal of being a general CRDT engine.
*Tracked in [#22].*

### Production ICE/TURN guidance + mesh peer-count boundary — [#23]

The RTC sections (§13–§16) advertise only STUN. Two production realities are
under-documented for the data plane: TURN is required in the field (P2P is
blocked on many venue networks; without a relay, RTC data channels fail and
silently fall back to WS), and mesh data has a hard peer-count boundary that the
SDK should warn about. RFC 0001 applies this candor to media; the data-channel
path should match it. *Tracked in [#23].*

## What not to change

- The Project / control-plane / lockdown model (§3.5, §26) is well thought out.
- The declarative media plane + SFU seams (RFC 0001) are the strongest part of
  the design — build the SFU when the mesh cap bites, but don't touch the API.
- Resisting a full CRDT data model is the right scoping call.

## Recommended sequencing

1. **Binary framing ([#11]) + WebTransport ([#17])** — do them together; both
   touch the wire format and "nothing is released" makes now the cheap moment.
   These two most change what Starfish *can do*.
2. **Retained state / late-join ([#18]) + scheduled cues ([#19])** — the two that
   most directly serve the performance/installation goals.
3. **Hierarchical topics ([#20])** — the cheapest win; pairs with the signal
   bridge.
4. Fold in the correctness items ([#21], [#4], [#22], [#23]) alongside.

## Issue index

| Area | Issue |
| ---- | ----- |
| Binary framing / compact wire encoding | [#11] |
| WebTransport transport | [#17] |
| Retained topics + join snapshot | [#18] |
| Scheduled cues + clock sync | [#19] |
| Hierarchical / wildcard topics | [#20] |
| `v?: 2` vs `1` version defect | [#21] |
| Flow control / backpressure | [#4] |
| Per-key data subscription + opt-in CRDT | [#22] |
| Production ICE/TURN + mesh boundary | [#23] |

[#4]: https://github.com/driangle/starfish/issues/4
[#5]: https://github.com/driangle/starfish/issues/5
[#6]: https://github.com/driangle/starfish/issues/6
[#11]: https://github.com/driangle/starfish/issues/11
[#17]: https://github.com/driangle/starfish/issues/17
[#18]: https://github.com/driangle/starfish/issues/18
[#19]: https://github.com/driangle/starfish/issues/19
[#20]: https://github.com/driangle/starfish/issues/20
[#21]: https://github.com/driangle/starfish/issues/21
[#22]: https://github.com/driangle/starfish/issues/22
[#23]: https://github.com/driangle/starfish/issues/23
