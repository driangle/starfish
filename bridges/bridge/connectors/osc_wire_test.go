package connectors

import (
	"bytes"
	"reflect"
	"testing"
)

// TestMessageRoundTrip encodes a message with one of every supported arg type
// and parses it back, confirming the wire codec is its own inverse.
func TestMessageRoundTrip(t *testing.T) {
	msg := oscMessage{
		Address: "/synth/voice",
		Args: []oscArg{
			{Type: oscInt32, Value: int32(440)},
			{Type: oscFloat32, Value: float32(1.5)},
			{Type: oscString, Value: "hello"},
			{Type: oscBlob, Value: []byte{0xde, 0xad, 0xbe, 0xef, 0x01}},
			{Type: oscInt64, Value: int64(1 << 40)},
			{Type: oscFloat64, Value: float64(3.141592653589793)},
			{Type: oscTrue, Value: nil},
			{Type: oscFalse, Value: nil},
			{Type: oscNil, Value: nil},
			{Type: oscInfinit, Value: nil},
		},
	}

	encoded, err := encodeMessage(msg)
	if err != nil {
		t.Fatalf("encodeMessage: %v", err)
	}
	if len(encoded)%4 != 0 {
		t.Fatalf("encoded length %d is not 4-byte aligned", len(encoded))
	}

	msgs, err := parsePacket(encoded)
	if err != nil {
		t.Fatalf("parsePacket: %v", err)
	}
	if len(msgs) != 1 {
		t.Fatalf("parsed %d messages, want 1", len(msgs))
	}
	if !reflect.DeepEqual(msgs[0], msg) {
		t.Fatalf("round-trip mismatch:\n got %+v\nwant %+v", msgs[0], msg)
	}
}

// TestParseKnownEncoding checks the exact wire bytes of a small message, so a
// regression in padding or endianness is caught against a fixed reference.
func TestParseKnownEncoding(t *testing.T) {
	// "/a" + ",i" + int32(7), each field padded to 4 bytes.
	want := []byte{
		'/', 'a', 0, 0, // address, null, pad
		',', 'i', 0, 0, // type tags, null, pad
		0, 0, 0, 7, // int32 big-endian
	}
	got, err := encodeMessage(oscMessage{Address: "/a", Args: []oscArg{{Type: oscInt32, Value: int32(7)}}})
	if err != nil {
		t.Fatalf("encodeMessage: %v", err)
	}
	if !bytes.Equal(got, want) {
		t.Fatalf("encoding = % X, want % X", got, want)
	}
}

// TestBundleFlattens confirms a bundle (including a nested bundle) is unpacked
// into a flat, ordered message slice.
func TestBundleFlattens(t *testing.T) {
	m1, _ := encodeMessage(oscMessage{Address: "/one", Args: []oscArg{{Type: oscInt32, Value: int32(1)}}})
	m2, _ := encodeMessage(oscMessage{Address: "/two", Args: []oscArg{{Type: oscInt32, Value: int32(2)}}})
	m3, _ := encodeMessage(oscMessage{Address: "/three", Args: []oscArg{{Type: oscInt32, Value: int32(3)}}})

	nested := encodeBundle(immediateTimetag, [][]byte{m2, m3})
	outer := encodeBundle(immediateTimetag, [][]byte{m1, nested})

	msgs, err := parsePacket(outer)
	if err != nil {
		t.Fatalf("parsePacket: %v", err)
	}
	got := make([]string, len(msgs))
	for i, m := range msgs {
		got[i] = m.Address
	}
	want := []string{"/one", "/two", "/three"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("bundle addresses = %v, want %v", got, want)
	}
}

// TestParseRejectsMalformed exercises the decoder's guards against short and
// invalid packets.
func TestParseRejectsMalformed(t *testing.T) {
	cases := map[string][]byte{
		"empty":                {},
		"unterminated address": {'/', 'a', 'b', 'c'},                       // no null in a 4-byte field
		"missing type tags":    append([]byte("/a\x00\x00"), 'x', 0, 0, 0), // tags don't start with ','
		"unknown type tag":     append([]byte("/a\x00\x00"), ',', 'q', 0, 0),
		"truncated int arg":    append([]byte("/a\x00\x00"), ',', 'i', 0, 0), // no 4 bytes of data
		"short bundle":         []byte("#bundle\x00"),                        // header but no timetag
		"bad bundle element":   append([]byte(bundleTag+"\x00\x00\x00\x00\x00\x00\x00\x00"), 0, 0, 0, 40),
	}
	for name, packet := range cases {
		if _, err := parsePacket(packet); err == nil {
			t.Errorf("%s: parsePacket = nil error, want error", name)
		}
	}
}

// TestEncodeRejectsTypeMismatch confirms the encoder validates that a value
// matches its declared type tag.
func TestEncodeRejectsTypeMismatch(t *testing.T) {
	_, err := encodeMessage(oscMessage{Address: "/a", Args: []oscArg{{Type: oscString, Value: 42}}})
	if err == nil {
		t.Fatal("encodeMessage with a non-string value for 's' = nil error, want error")
	}
}
