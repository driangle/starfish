package connectors

// This file is the foundation of the OSC 1.0 binary codec: the shared
// vocabulary (type tags, message types) and the byte-level read/write
// primitives both halves build on. Parsing (bytes → messages) lives in
// osc_parse.go and encoding (messages → bytes) in osc_encode.go; the
// map[string]any ⇄ oscMessage layer lives in osc_payload.go. None of it knows
// anything about ports, sockets, or the network.

import (
	"encoding/binary"
	"errors"
)

// OSC type tags. Only this set is modeled; anything else is rejected by the
// decoder (and skipped by the caller). i/f/s/b are OSC 1.0 required types; h/d
// and the no-data flag types are common extensions.
const (
	oscInt32   = 'i' // int32
	oscFloat32 = 'f' // float32
	oscString  = 's' // OSC-string
	oscBlob    = 'b' // OSC-blob (size-prefixed bytes)
	oscInt64   = 'h' // int64
	oscFloat64 = 'd' // float64
	oscTrue    = 'T' // boolean true  (no data)
	oscFalse   = 'F' // boolean false (no data)
	oscNil     = 'N' // nil           (no data)
	oscInfinit = 'I' // infinitum     (no data)
)

// bundleTag is the 8-byte OSC-string that opens every bundle.
const bundleTag = "#bundle\x00"

// oscMessage is a single OSC message: an address pattern and its typed arguments.
type oscMessage struct {
	Address string
	Args    []oscArg
}

// oscArg is one argument: its OSC type tag and decoded Go value. Value is nil
// for the no-data flag types (T/F/N/I), whose meaning lives entirely in Type.
type oscArg struct {
	Type  byte
	Value any // int32, float32, int64, float64, string, []byte, or nil
}

// --- primitive read/write ---------------------------------------------------
//
// OSC pads every field to a 4-byte boundary. The write helpers build onto a
// buffer whose length is always a multiple of 4, so appends stay aligned.

// align4 rounds n up to the next multiple of 4.
func align4(n int) int { return (n + 3) &^ 3 }

// readString reads an OSC-string (null-terminated, padded to 4 bytes) at pos.
func readString(b []byte, pos int) (string, int, error) {
	if pos < 0 || pos > len(b) {
		return "", 0, errors.New("osc: string offset out of range")
	}
	z := -1
	for i := pos; i < len(b); i++ {
		if b[i] == 0 {
			z = i
			break
		}
	}
	if z < 0 {
		return "", 0, errors.New("osc: unterminated string")
	}
	s := string(b[pos:z])
	end := pos + align4(z-pos+1) // include the terminating null
	if end > len(b) {
		return "", 0, errors.New("osc: string padding exceeds packet")
	}
	return s, end, nil
}

// readBlob reads an OSC-blob: an int32 size followed by that many bytes, padded
// to a 4-byte boundary.
func readBlob(b []byte, pos int) ([]byte, int, error) {
	size, pos, err := readInt32(b, pos)
	if err != nil {
		return nil, 0, err
	}
	if size < 0 || pos+int(size) > len(b) {
		return nil, 0, errors.New("osc: blob size out of range")
	}
	data := make([]byte, size)
	copy(data, b[pos:pos+int(size)])
	end := pos + align4(int(size))
	if end > len(b) {
		return nil, 0, errors.New("osc: blob padding exceeds packet")
	}
	return data, end, nil
}

func readUint32(b []byte, pos int) (uint32, int, error) {
	if pos+4 > len(b) {
		return 0, 0, errors.New("osc: truncated 32-bit value")
	}
	return binary.BigEndian.Uint32(b[pos:]), pos + 4, nil
}

func readInt32(b []byte, pos int) (int32, int, error) {
	v, pos, err := readUint32(b, pos)
	return int32(v), pos, err
}

func readUint64(b []byte, pos int) (uint64, int, error) {
	if pos+8 > len(b) {
		return 0, 0, errors.New("osc: truncated 64-bit value")
	}
	return binary.BigEndian.Uint64(b[pos:]), pos + 8, nil
}

func readInt64(b []byte, pos int) (int64, int, error) {
	v, pos, err := readUint64(b, pos)
	return int64(v), pos, err
}

// writeString appends an OSC-string: the bytes, a null terminator, and null
// padding up to the next 4-byte boundary.
func writeString(buf []byte, s string) []byte {
	buf = append(buf, s...)
	buf = append(buf, 0)
	for len(buf)%4 != 0 {
		buf = append(buf, 0)
	}
	return buf
}

// writeBlob appends an OSC-blob: an int32 size, the bytes, and null padding.
func writeBlob(buf []byte, data []byte) []byte {
	buf = appendUint32(buf, uint32(len(data)))
	buf = append(buf, data...)
	for len(buf)%4 != 0 {
		buf = append(buf, 0)
	}
	return buf
}

func appendUint32(buf []byte, v uint32) []byte {
	return binary.BigEndian.AppendUint32(buf, v)
}

func appendUint64(buf []byte, v uint64) []byte {
	return binary.BigEndian.AppendUint64(buf, v)
}

// asInt64 coerces a Go number to int64, tolerating the float64 that JSON decode
// yields for every number. It reports ok=false for non-numbers.
func asInt64(v any) (int64, bool) {
	switch n := v.(type) {
	case int64:
		return n, true
	case int32:
		return int64(n), true
	case int:
		return int64(n), true
	case float64:
		return int64(n), true
	case float32:
		return int64(n), true
	default:
		return 0, false
	}
}

// asFloat64 coerces a Go number to float64, tolerating ints as well.
func asFloat64(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case float32:
		return float64(n), true
	case int64:
		return float64(n), true
	case int32:
		return float64(n), true
	case int:
		return float64(n), true
	default:
		return 0, false
	}
}
