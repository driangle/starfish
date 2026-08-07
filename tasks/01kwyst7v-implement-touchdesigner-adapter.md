---
title: "Build starfishClient TOX Component"
id: "01kwyst7v"
status: pending
priority: medium
type: feature
tags: ["adapter", "touchdesigner", "python", "tox"]
touches: ["adapters"]
created_at: "2026-07-07"
dependencies: ["01kwyst2r", "01kyvh0we", "01kyvy26v"]
phase: mvp
---

# Build starfishClient TOX Component

## Objective

Build a reusable `.tox` component (`starfishClient`) for TouchDesigner that wraps the existing Starfish Python SDK (`StarfishClient`) rather than reimplementing the protocol. The TOX is the primary integration point for artists using Starfish in TD networks for live visuals, installations, and performances. Located in `adapters/touchdesigner/`.

**Build against the Project model from the start** (see `[[01kyvh0we]]` and the refactored Python SDK `[[01kyvy26v]]`): the Connection page exposes a **Project** (not the older "namespace"), and matchmaking is via a declared **policy** rather than client-side pool creation. There is no separate "refactor TouchDesigner adapter for the Project model" task — incorporate it here.

## Tasks

### Custom Parameters

- [ ] Create `starfishClient` COMP with custom parameter pages
- [ ] **Connection page**: server URL, project (isolation scope + declared config, spec §3.5; blank = `default`), auto-connect toggle
- [ ] **Matchmaking**: expose a `policy` parameter so the TOX can join a Project and be matched into a session via a declared policy (no client-side matchmaking); reuse the Python SDK's `join(project, policy=…)`
- [ ] **Session page**: session name, instance (reuse a session name for a distinct room, blank = `default`), join-on-connect toggle
- [ ] **Identity page**: client name, role, meta (JSON string — maps to `ClientIdentity.meta`)
- [ ] **Auth page**: auth type menu (none/token), token string
- [ ] **RTC data-plane page** (advanced): enable-RTC toggle, ICE servers (JSON string → `RTCOptions.ice_servers`). Note: the SDK has **no** `ws/rtc/auto` transport preference — RTC is an explicit data-plane opened per-peer via `connect_rtc(peer_id, channels)`, not a fallback transport. Expose enable + ICE config here; per-peer RTC connect lives in the promoted Python API.
- [ ] **Reconnect page**: enabled toggle, max retries, base delay, max delay

### SDK Integration & Async Bridge

- [ ] Initialize `StarfishClient` (via `StarfishClientOptions`) from custom parameter values
- [ ] Run SDK async event loop on a background thread (must not block TD cook)
- [ ] Bridge the SDK's reactive surface, not just callbacks: subscribe to the `Observable`s (`connection_state`, `peers`, `clients`, `presence`) and `EventStream`s (`topic_stream(topic)`, `data_changed`, `data_key_stream(key)`, `events(filter)`) and enqueue their emissions
- [ ] Implement thread-safe update queue: SDK Observable/EventStream emissions enqueue updates on the loop thread, TD cook thread drains and applies them to DAT/CHOP outputs
- [ ] Bind COMP lifecycle (create/destroy/enable/disable) to SDK connect/disconnect; unsubscribe all Observables/EventStreams on teardown
- [ ] Re-initialize client when connection parameters change

### DAT Outputs

- [ ] **Messages DAT**: table output for incoming topic messages and direct messages (columns: timestamp, type, from, topic, payload)
- [ ] **Presence DAT**: table output for current peer presence data (columns: client_id, name, role, payload)
- [ ] **Events DAT**: table output for connection/session/error events (columns: timestamp, type, details)
- [ ] **State DAT**: single-row table showing connection state, session name, client ID, error info
- [ ] Ring-buffer or max-row limit on Messages/Events DATs to prevent unbounded growth

### CHOP Outputs

- [ ] **Connection CHOP**: channels for connection state (connected, reconnecting, etc.), latency
- [ ] **Presence Count CHOP**: channel for current peer count

### Topic Subscribe/Publish

- [ ] Subscribe to topics via custom parameter (comma-separated) or Python API
- [ ] Auto-resubscribe to topics on reconnect
- [ ] Publish to a topic from Python API (`op('starfishClient').Publish(topic, payload)`)
- [ ] Route topic messages to Messages DAT output

### Direct Messaging & Broadcast

- [ ] Send direct message to one or more clients via Python API
- [ ] Broadcast to all peers via Python API
- [ ] Route incoming direct/broadcast messages to Messages DAT output

### Shared Data Operations

- [ ] Save/get shared data via Python API
- [ ] Surface data change events in Events DAT

### Presence

- [ ] Set local presence via Python API or custom parameter (JSON string)
- [ ] Reflect all peer presence in Presence DAT
- [ ] Update Presence DAT on peer join/leave/change

### Reconnection

- [ ] Automatic reconnect using SDK `ReconnectOptions` (driven by custom parameters)
- [ ] Auto-rejoin session and resubscribe to topics after reconnect
- [ ] Surface reconnection events in Events DAT and Connection CHOP

### Promoted Python API

- [ ] Expose promoted methods on the COMP extension (thin wrappers over `StarfishClient`):
  - `Connect()`, `Disconnect()`
  - `Join(session, options=None)` (accepts `JoinOptions`, incl. `instance`), `Leave()`
  - `Subscribe(topic)`, `Unsubscribe(topic)`, `Publish(topic, payload, options=None)` (`options` is `HeaderOptions`)
  - `Send(to, payload, options=None)` (`to` is str or list), `Broadcast(payload, include_self=False, options=None)`
  - `PresenceSet(payload)`
  - `Save(options)` (`SaveOptions`), `Get(key, scope='session')`
  - RTC data-plane: `ConnectRtc(peer_id, channels=None)`, `DisconnectRtc(peer_id)`, `RtcSend(peer_id, channel, payload)`
- [ ] Expose read-only promoted properties: `ConnectionState`, `ClientId`, `Namespace`, `SessionName`, `Peers` (from the `peers` Observable), `RtcPeers`

### Media (WebRTC video/audio) — in scope

TouchDesigner is a video tool, so the SDK's media data-plane is a primary integration point, not an afterthought. Uses `client.media` (`Media`), `Publication`, `RemoteStream`, `ShareOptions`.

- [ ] Publish a TOP as an outgoing video track via the SDK media API (`client.media`), rate/resolution configurable
- [ ] Receive remote peer streams (`RemoteStream`) and expose them as TOP outputs (one per peer, or a selectable/indexed TOP)
- [ ] Surface published/subscribed media state (active tracks, peers) in the Presence or a dedicated Media DAT
- [ ] Promoted API: `Publish`/`Unpublish` media (name collision with topic `Publish` — use distinct method names, e.g. `PublishMedia`/`ShareStream`), and stream accessors
- [ ] Note: media requires the RTC data-plane enabled (aiortc); document the dependency and degrade gracefully when RTC is disabled

### Pools (matchmaking) — out of scope

The SDK exposes a pool/matchmaking API (`pool_enter/leave/claim/accept/reject/assign`, `pool_members`, `pool_matched`). This is **intentionally out of scope** for the initial TOX, matching the p5.js / three.js adapters which also omit pools. Revisit in a follow-up if TD use cases demand it.

### Helper Components

- [ ] **topicToChop**: child COMP that converts a JSON topic stream into CHOP channels (configurable key mapping)
- [ ] **chopPublisher**: child COMP that publishes CHOP channel values to a topic at a configurable, rate-limited frequency

### Protocol Compliance

The TOX does **no** frame construction or parsing — the Python SDK owns the entire `header`/`payload` envelope (`resource`/`method`/`kind`) and structured `StarfishError` handling. This section is therefore just an end-to-end verification, not implementation work.

- [ ] Handle errors via the SDK's structured `StarfishError` (surface `code`/`message`/`resource` in the Events/State DAT)
- [ ] Verify adapter works end-to-end against the current envelope-based Python SDK (no direct WebSocket or frame handling anywhere in the TOX)

### Testing & Examples

- [ ] Write unit tests for the async bridge / update queue logic (outside TD)
- [ ] Write unit tests for DAT/CHOP output formatting logic
- [ ] Add example `.toe` project demonstrating: connect, subscribe, publish, presence, multi-instance communication

## Acceptance Criteria

- Component is a single `.tox` file that can be dropped into any TD project
- All protocol communication goes through the Python SDK — no direct WebSocket or frame handling
- Custom parameters allow full configuration without writing any Python
- Network I/O runs on a background thread; TD cook thread never blocks on SDK calls
- SDK callbacks enqueue updates that are applied safely during TD execution
- Messages, presence, events, connection state, and errors are surfaced through DAT and CHOP outputs
- Topics auto-resubscribe and session auto-rejoins after reconnect
- Promoted Python API provides full SDK functionality for advanced users
- `topicToChop` helper converts JSON topic data to CHOP channels
- `chopPublisher` helper publishes CHOP values at a rate-limited frequency
- Namespace and session instance are configurable via custom parameters (default to `default` when blank)
- RTC data-plane can be enabled with configurable ICE servers; per-peer RTC connections are drivable from the promoted Python API
- Media: a TOP can be published as an outgoing WebRTC track and remote peer streams are exposed as TOP outputs (requires RTC enabled)
- Clean teardown when component is deleted or disabled (background thread stops, Observables/EventStreams unsubscribed, connection closes)
- Example project demonstrates common patterns with multiple TD instances
