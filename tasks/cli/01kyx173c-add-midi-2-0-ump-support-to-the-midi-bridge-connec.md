---
title: "Add MIDI 2.0 (UMP) support to the MIDI bridge connector"
id: "01kyx173c"
phase: mvp-follow-up
status: pending
priority: medium
type: feature
tags: ["bridge", "midi"]
touches: ["bridge"]
created_at: "2026-07-31"
---

# Add MIDI 2.0 (UMP) support to the MIDI bridge connector

## Objective

The MIDI bridge connector (`bridges/bridge/connectors/midi*.go`) currently
speaks MIDI 1.0 only. It parses classic channel-voice messages (status nibble
`0x80`–`0xE0`) with 7-bit values / 14-bit pitch bend, and drops SysEx,
clock/realtime, and all system messages. There is no UMP (Universal MIDI
Packet), MIDI-CI, or protocol negotiation.

Add MIDI 2.0 support so the connector can bridge MIDI 2.0 devices: decode and
encode Universal MIDI Packets with their higher-resolution fields (16-bit
velocity, 32-bit controllers, per-note controllers), while continuing to
interoperate with MIDI 1.0 devices.

## Tasks

- [ ] Evaluate MIDI 2.0 / UMP support in the current dependency
      (`gitlab.com/gomidi/midi/v2`, MIDI 1.0 as used). Decide whether to extend
      it, add a UMP library, or hand-roll UMP parsing.
- [ ] Define the payload schema for MIDI 2.0 messages (extend the existing
      `map[string]any` `type` + fields model) — velocity/controller resolution,
      per-note controllers, group/channel addressing.
- [ ] Implement UMP decode (device → topic) in the `in` path alongside the
      existing MIDI 1.0 parser in `midi_message.go`.
- [ ] Implement UMP encode (topic → device) in the `out` path alongside
      `midi_decode.go`, with range validation for the wider fields.
- [ ] Handle protocol selection/negotiation: detect device capability
      (MIDI-CI) or expose an explicit `--protocol` flag; fall back to MIDI 1.0.
- [ ] Preserve MIDI 1.0 ↔ MIDI 2.0 down/up-conversion behavior where both ends
      differ (per the MIDI 2.0 default translation rules).
- [ ] Update `midi_driver.go` / `midi_devices.go` if the driver backend needs
      UMP-capable endpoints.
- [ ] Add unit tests (`midi_message_test.go`, decode tests) and an integration
      test under `bridges/bridge/integration/midi/` for round-trip UMP.
- [ ] Update connector docs / help text and any relevant task/RFC references.

## Acceptance Criteria

- The connector can decode and encode MIDI 2.0 UMP channel-voice messages
  (note on/off with 16-bit velocity, 32-bit control change, program change,
  pitch bend, aftertouch, per-note controllers).
- Protocol is selectable (negotiated via MIDI-CI or an explicit flag) and
  cleanly falls back to MIDI 1.0 for 1.0-only devices.
- MIDI 1.0 behavior is unchanged for existing devices and payloads.
- Unit and integration tests cover round-trip encode/decode for MIDI 2.0
  message types and 1.0↔2.0 conversion.
- `taskmd validate` passes and the bridge builds/tests green.
