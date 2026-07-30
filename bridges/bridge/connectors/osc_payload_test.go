package connectors

import (
	"reflect"
	"testing"
)

// TestMessagePayloadShape confirms the in path emits the canonical
// { address, args:[{type,value}] } shape, with blobs base64-encoded and flag
// types carrying their implied value.
func TestMessagePayloadShape(t *testing.T) {
	m := oscMessage{
		Address: "/synth/freq",
		Args: []oscArg{
			{Type: oscFloat32, Value: float32(440)},
			{Type: oscString, Value: "sine"},
			{Type: oscBlob, Value: []byte{0x01, 0x02}},
			{Type: oscTrue},
			{Type: oscNil},
		},
	}
	got := messagePayload(m)
	want := map[string]any{
		"address": "/synth/freq",
		"args": []any{
			map[string]any{"type": "f", "value": float32(440)},
			map[string]any{"type": "s", "value": "sine"},
			map[string]any{"type": "b", "value": "AQI="}, // base64 of {0x01,0x02}
			map[string]any{"type": "T", "value": true},
			map[string]any{"type": "N", "value": nil},
		},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("payload =\n %+v\nwant\n %+v", got, want)
	}
}

// TestEncodePayloadRoundTrip takes a canonical payload (as it would arrive over
// the topic, numbers decoded as float64) and confirms it encodes to bytes that
// parse back to the same message.
func TestEncodePayloadRoundTrip(t *testing.T) {
	payload := map[string]any{
		"address": "/mix/gain",
		"args": []any{
			map[string]any{"type": "i", "value": float64(7)},
			map[string]any{"type": "f", "value": float64(0.5)},
			map[string]any{"type": "s", "value": "left"},
			map[string]any{"type": "b", "value": "AQI="},
		},
	}
	packet, err := encodePayload(payload)
	if err != nil {
		t.Fatalf("encodePayload: %v", err)
	}
	msgs, err := parsePacket(packet)
	if err != nil {
		t.Fatalf("parsePacket: %v", err)
	}
	want := oscMessage{Address: "/mix/gain", Args: []oscArg{
		{Type: oscInt32, Value: int32(7)},
		{Type: oscFloat32, Value: float32(0.5)},
		{Type: oscString, Value: "left"},
		{Type: oscBlob, Value: []byte{0x01, 0x02}},
	}}
	if !reflect.DeepEqual(msgs[0], want) {
		t.Fatalf("decoded = %+v, want %+v", msgs[0], want)
	}
}

// TestInferBareArgs confirms the out path accepts bare scalar args and infers a
// reasonable OSC type for each.
func TestInferBareArgs(t *testing.T) {
	payload := map[string]any{
		"address": "/a",
		"args":    []any{float64(3), float64(2.5), "s", true, false, nil},
	}
	packet, err := encodePayload(payload)
	if err != nil {
		t.Fatalf("encodePayload: %v", err)
	}
	msgs, err := parsePacket(packet)
	if err != nil {
		t.Fatalf("parsePacket: %v", err)
	}
	gotTypes := make([]byte, len(msgs[0].Args))
	for i, a := range msgs[0].Args {
		gotTypes[i] = a.Type
	}
	// integral->i, fractional->f, string->s, true->T, false->F, nil->N
	if want := []byte{oscInt32, oscFloat32, oscString, oscTrue, oscFalse, oscNil}; !reflect.DeepEqual(gotTypes, want) {
		t.Fatalf("inferred types = %q, want %q", gotTypes, want)
	}
}

// TestEncodeBundlePayload confirms an { elements } payload becomes a bundle that
// unpacks back into its messages.
func TestEncodeBundlePayload(t *testing.T) {
	payload := map[string]any{
		"elements": []any{
			map[string]any{"address": "/one", "args": []any{map[string]any{"type": "i", "value": float64(1)}}},
			map[string]any{"address": "/two", "args": []any{map[string]any{"type": "i", "value": float64(2)}}},
		},
	}
	packet, err := encodePayload(payload)
	if err != nil {
		t.Fatalf("encodePayload: %v", err)
	}
	msgs, err := parsePacket(packet)
	if err != nil {
		t.Fatalf("parsePacket: %v", err)
	}
	if len(msgs) != 2 || msgs[0].Address != "/one" || msgs[1].Address != "/two" {
		t.Fatalf("bundle unpacked to %+v, want /one then /two", msgs)
	}
}

// TestEncodePayloadRejectsBadInput covers the out path's validation of malformed
// payloads.
func TestEncodePayloadRejectsBadInput(t *testing.T) {
	cases := map[string]map[string]any{
		"missing address": {"args": []any{}},
		"empty address":   {"address": ""},
		"args not array":  {"address": "/a", "args": "nope"},
		"bad arg type":    {"address": "/a", "args": []any{map[string]any{"type": "xy", "value": 1}}},
		"unhandled value": {"address": "/a", "args": []any{[]any{1, 2}}},
	}
	for name, payload := range cases {
		if _, err := encodePayload(payload); err == nil {
			t.Errorf("%s: encodePayload = nil error, want error", name)
		}
	}
}
