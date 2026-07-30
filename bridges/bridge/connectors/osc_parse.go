package connectors

// The wire → messages half of the OSC codec (the in path). It decodes a UDP
// datagram into structured messages, unpacking bundles recursively so callers
// never have to know whether a message arrived bare or nested. The inverse
// (messages → wire) lives in osc_encode.go.

import (
	"encoding/binary"
	"errors"
	"fmt"
	"math"
)

// parsePacket decodes one UDP datagram into a flat slice of messages. A bundle
// is unpacked recursively (nested bundles too), so callers on the in path never
// have to know whether a message arrived bare or inside a bundle.
func parsePacket(b []byte) ([]oscMessage, error) {
	if len(b) == 0 {
		return nil, errors.New("osc: empty packet")
	}
	if b[0] == '#' {
		return parseBundle(b)
	}
	m, err := parseMessage(b)
	if err != nil {
		return nil, err
	}
	return []oscMessage{m}, nil
}

// parseBundle decodes a "#bundle" packet, flattening its elements (each a nested
// message or bundle) into a single message slice. The bundle timetag is not
// modeled — the in path publishes each contained message on its own.
func parseBundle(b []byte) ([]oscMessage, error) {
	if len(b) < 16 { // 8-byte "#bundle\0" + 8-byte timetag
		return nil, errors.New("osc: bundle too short")
	}
	if string(b[:8]) != bundleTag {
		return nil, errors.New("osc: malformed bundle header")
	}
	pos := 16 // skip header + timetag
	var out []oscMessage
	for pos < len(b) {
		if pos+4 > len(b) {
			return nil, errors.New("osc: truncated bundle element size")
		}
		size := int(binary.BigEndian.Uint32(b[pos:]))
		pos += 4
		if size < 0 || pos+size > len(b) {
			return nil, errors.New("osc: bundle element size out of range")
		}
		msgs, err := parsePacket(b[pos : pos+size])
		if err != nil {
			return nil, err
		}
		out = append(out, msgs...)
		pos += size
	}
	return out, nil
}

// parseMessage decodes a single OSC message: address, type-tag string, args.
func parseMessage(b []byte) (oscMessage, error) {
	addr, pos, err := readString(b, 0)
	if err != nil {
		return oscMessage{}, err
	}
	tags, pos, err := readString(b, pos)
	if err != nil {
		return oscMessage{}, err
	}
	if len(tags) == 0 || tags[0] != ',' {
		return oscMessage{}, errors.New("osc: missing type-tag string")
	}

	args := make([]oscArg, 0, len(tags)-1)
	for i := 1; i < len(tags); i++ {
		tag := tags[i]
		var value any
		switch tag {
		case oscInt32:
			var v int32
			v, pos, err = readInt32(b, pos)
			value = v
		case oscFloat32:
			var bits uint32
			bits, pos, err = readUint32(b, pos)
			value = math.Float32frombits(bits)
		case oscInt64:
			var v int64
			v, pos, err = readInt64(b, pos)
			value = v
		case oscFloat64:
			var bits uint64
			bits, pos, err = readUint64(b, pos)
			value = math.Float64frombits(bits)
		case oscString:
			var v string
			v, pos, err = readString(b, pos)
			value = v
		case oscBlob:
			var v []byte
			v, pos, err = readBlob(b, pos)
			value = v
		case oscTrue, oscFalse, oscNil, oscInfinit:
			value = nil // no payload bytes
		default:
			return oscMessage{}, fmt.Errorf("osc: unsupported type tag %q", string(tag))
		}
		if err != nil {
			return oscMessage{}, err
		}
		args = append(args, oscArg{Type: tag, Value: value})
	}
	return oscMessage{Address: addr, Args: args}, nil
}
