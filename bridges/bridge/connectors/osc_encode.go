package connectors

// The messages → wire half of the OSC codec (the out path). It serializes a
// message (or a bundle of pre-encoded elements) into OSC 1.0 wire bytes. The
// inverse (wire → messages) lives in osc_parse.go.

import (
	"fmt"
	"math"
)

// encodeMessage serializes a message to OSC wire bytes. It errors if an arg's
// Value does not match its declared Type.
func encodeMessage(m oscMessage) ([]byte, error) {
	var buf []byte
	buf = writeString(buf, m.Address)

	tags := make([]byte, 0, len(m.Args)+1)
	tags = append(tags, ',')
	var data []byte
	for _, a := range m.Args {
		tags = append(tags, a.Type)
		var err error
		if data, err = appendArg(data, a); err != nil {
			return nil, err
		}
	}
	buf = writeString(buf, string(tags))
	return append(buf, data...), nil
}

// encodeBundle serializes a timetag and pre-encoded elements into a bundle.
func encodeBundle(timetag uint64, elements [][]byte) []byte {
	buf := make([]byte, 0, 16)
	buf = append(buf, bundleTag...)
	buf = appendUint64(buf, timetag)
	for _, el := range elements {
		buf = appendUint32(buf, uint32(len(el)))
		buf = append(buf, el...)
	}
	return buf
}

// appendArg encodes one argument's data bytes for a given type tag. Flag types
// (T/F/N/I) contribute no bytes.
func appendArg(data []byte, a oscArg) ([]byte, error) {
	switch a.Type {
	case oscInt32:
		v, ok := asInt64(a.Value)
		if !ok {
			return nil, typeErr(a)
		}
		return appendUint32(data, uint32(int32(v))), nil
	case oscInt64:
		v, ok := asInt64(a.Value)
		if !ok {
			return nil, typeErr(a)
		}
		return appendUint64(data, uint64(v)), nil
	case oscFloat32:
		v, ok := asFloat64(a.Value)
		if !ok {
			return nil, typeErr(a)
		}
		return appendUint32(data, math.Float32bits(float32(v))), nil
	case oscFloat64:
		v, ok := asFloat64(a.Value)
		if !ok {
			return nil, typeErr(a)
		}
		return appendUint64(data, math.Float64bits(v)), nil
	case oscString:
		v, ok := a.Value.(string)
		if !ok {
			return nil, typeErr(a)
		}
		return writeString(data, v), nil
	case oscBlob:
		v, ok := a.Value.([]byte)
		if !ok {
			return nil, typeErr(a)
		}
		return writeBlob(data, v), nil
	case oscTrue, oscFalse, oscNil, oscInfinit:
		return data, nil
	default:
		return nil, fmt.Errorf("osc: unsupported type tag %q", string(a.Type))
	}
}

func typeErr(a oscArg) error {
	return fmt.Errorf("osc: value %v (%T) does not match type tag %q", a.Value, a.Value, string(a.Type))
}
