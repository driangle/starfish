package connectors

import "fmt"

// This file is the payload → MIDI half of the connector's translation layer
// (the out path). It validates every field so only well-formed MIDI reaches the
// device. Its inverse lives in midi_encode.go.

// DecodeMessage converts a structured payload back into a raw MIDI channel-voice
// message. It validates the type and the numeric ranges of every field so that
// only valid MIDI reaches the device.
func DecodeMessage(p map[string]any) ([]byte, error) {
	kind, ok := p["type"].(string)
	if !ok {
		return nil, fmt.Errorf("payload missing string %q field", "type")
	}

	ch, err := field7(p, "channel", 0, 15)
	if err != nil {
		return nil, err
	}
	status := func(nibble byte) byte { return nibble | ch }

	switch kind {
	case typeNoteOn:
		return noteMessage(p, status(statusNoteOn))
	case typeNoteOff:
		return noteMessage(p, status(statusNoteOff))
	case typePolyAftertouch:
		key, err := field7(p, "note", 0, 127)
		if err != nil {
			return nil, err
		}
		pressure, err := field7(p, "pressure", 0, 127)
		if err != nil {
			return nil, err
		}
		return []byte{status(statusPolyAftertouch), key, pressure}, nil
	case typeControlChange:
		ctrl, err := field7(p, "controller", 0, 127)
		if err != nil {
			return nil, err
		}
		val, err := field7(p, "value", 0, 127)
		if err != nil {
			return nil, err
		}
		return []byte{status(statusControlChange), ctrl, val}, nil
	case typeProgramChange:
		prog, err := field7(p, "program", 0, 127)
		if err != nil {
			return nil, err
		}
		return []byte{status(statusProgramChange), prog}, nil
	case typeChannelAftertouch:
		pressure, err := field7(p, "pressure", 0, 127)
		if err != nil {
			return nil, err
		}
		return []byte{status(statusChannelAftertouch), pressure}, nil
	case typePitchBend:
		v, err := intField(p, "value")
		if err != nil {
			return nil, err
		}
		raw := v + pitchBendCenter
		if raw < 0 || raw > 16383 {
			return nil, fmt.Errorf("pitchBend value %d out of range (-8192..8191)", v)
		}
		return []byte{status(statusPitchBend), byte(raw & 0x7F), byte(raw >> 7 & 0x7F)}, nil
	default:
		return nil, fmt.Errorf("unsupported MIDI message type %q", kind)
	}
}

// noteMessage builds a note-on/note-off message from a payload's note/velocity.
func noteMessage(p map[string]any, status byte) ([]byte, error) {
	key, err := field7(p, "note", 0, 127)
	if err != nil {
		return nil, err
	}
	vel, err := field7(p, "velocity", 0, 127)
	if err != nil {
		return nil, err
	}
	return []byte{status, key, vel}, nil
}

// field7 reads an integer payload field and asserts it fits in [min, max],
// returning it as a byte. Used for the 7-bit fields that dominate MIDI.
func field7(p map[string]any, name string, min, max int) (byte, error) {
	v, err := intField(p, name)
	if err != nil {
		return 0, err
	}
	if v < min || v > max {
		return 0, fmt.Errorf("%s %d out of range (%d..%d)", name, v, min, max)
	}
	return byte(v), nil
}

// intField coerces a JSON-decoded payload field to an int. JSON numbers arrive
// as float64 over the wire, but locally-built payloads use int, so both are
// accepted.
func intField(p map[string]any, name string) (int, error) {
	v, ok := p[name]
	if !ok {
		return 0, fmt.Errorf("payload missing %q field", name)
	}
	switch n := v.(type) {
	case float64:
		return int(n), nil
	case int:
		return n, nil
	case int64:
		return int(n), nil
	default:
		return 0, fmt.Errorf("payload field %q is not a number", name)
	}
}
