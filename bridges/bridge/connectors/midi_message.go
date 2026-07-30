package connectors

// This file holds the shared vocabulary of the connector's pure, dependency-free
// translation layer — the message-type names and status bytes — plus the MIDI →
// payload half (the in path). The payload → MIDI inverse lives in
// midi_decode.go. Neither knows anything about ports, drivers, or the network,
// which keeps them trivially testable in isolation.

// MIDI message types, used as the "type" field of every payload.
const (
	typeNoteOn            = "noteOn"
	typeNoteOff           = "noteOff"
	typeControlChange     = "controlChange"
	typeProgramChange     = "programChange"
	typePitchBend         = "pitchBend"
	typeChannelAftertouch = "channelAftertouch"
	typePolyAftertouch    = "polyAftertouch"
)

// Status nibbles for channel-voice messages (high nibble of the status byte).
const (
	statusNoteOff           = 0x80
	statusNoteOn            = 0x90
	statusPolyAftertouch    = 0xA0
	statusControlChange     = 0xB0
	statusProgramChange     = 0xC0
	statusChannelAftertouch = 0xD0
	statusPitchBend         = 0xE0
)

// pitchBendCenter is the 14-bit value that represents no bend; payloads expose
// pitch bend as a signed offset from this center (-8192..8191).
const pitchBendCenter = 8192

// EncodeMessage converts a raw MIDI channel-voice message into a structured
// payload. It returns ok=false for anything it does not model (system messages,
// clock, sysex, malformed frames), so callers can skip them silently.
//
// A note-on with velocity 0 is normalized to a noteOff, following the running-
// status convention many devices use.
func EncodeMessage(msg []byte) (map[string]any, bool) {
	if len(msg) < 2 || msg[0] < 0x80 {
		return nil, false
	}

	status := msg[0] & 0xF0
	channel := int(msg[0] & 0x0F)

	switch status {
	case statusNoteOn:
		if len(msg) < 3 {
			return nil, false
		}
		if msg[2] == 0 { // velocity 0 == note off
			return note(typeNoteOff, channel, msg[1], 0), true
		}
		return note(typeNoteOn, channel, msg[1], msg[2]), true
	case statusNoteOff:
		if len(msg) < 3 {
			return nil, false
		}
		return note(typeNoteOff, channel, msg[1], msg[2]), true
	case statusPolyAftertouch:
		if len(msg) < 3 {
			return nil, false
		}
		return map[string]any{
			"type": typePolyAftertouch, "channel": channel,
			"note": int(msg[1]), "pressure": int(msg[2]),
		}, true
	case statusControlChange:
		if len(msg) < 3 {
			return nil, false
		}
		return map[string]any{
			"type": typeControlChange, "channel": channel,
			"controller": int(msg[1]), "value": int(msg[2]),
		}, true
	case statusProgramChange:
		return map[string]any{
			"type": typeProgramChange, "channel": channel,
			"program": int(msg[1]),
		}, true
	case statusChannelAftertouch:
		return map[string]any{
			"type": typeChannelAftertouch, "channel": channel,
			"pressure": int(msg[1]),
		}, true
	case statusPitchBend:
		if len(msg) < 3 {
			return nil, false
		}
		raw := int(msg[1]) | int(msg[2])<<7 // 14-bit, LSB first
		return map[string]any{
			"type": typePitchBend, "channel": channel,
			"value": raw - pitchBendCenter,
		}, true
	default:
		return nil, false
	}
}

// note builds the shared shape for note-on and note-off payloads.
func note(kind string, channel int, key, velocity byte) map[string]any {
	return map[string]any{
		"type": kind, "channel": channel,
		"note": int(key), "velocity": int(velocity),
	}
}
