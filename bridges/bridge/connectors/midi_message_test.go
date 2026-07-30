package connectors

import (
	"reflect"
	"testing"
)

func TestEncodeMessage(t *testing.T) {
	tests := []struct {
		name string
		msg  []byte
		want map[string]any
	}{
		{
			name: "noteOn",
			msg:  []byte{0x90, 60, 127},
			want: map[string]any{"type": "noteOn", "channel": 0, "note": 60, "velocity": 127},
		},
		{
			name: "noteOn on channel 5",
			msg:  []byte{0x95, 64, 100},
			want: map[string]any{"type": "noteOn", "channel": 5, "note": 64, "velocity": 100},
		},
		{
			name: "noteOn velocity 0 becomes noteOff",
			msg:  []byte{0x90, 60, 0},
			want: map[string]any{"type": "noteOff", "channel": 0, "note": 60, "velocity": 0},
		},
		{
			name: "noteOff",
			msg:  []byte{0x83, 60, 40},
			want: map[string]any{"type": "noteOff", "channel": 3, "note": 60, "velocity": 40},
		},
		{
			name: "controlChange",
			msg:  []byte{0xB0, 7, 64},
			want: map[string]any{"type": "controlChange", "channel": 0, "controller": 7, "value": 64},
		},
		{
			name: "programChange",
			msg:  []byte{0xC2, 5},
			want: map[string]any{"type": "programChange", "channel": 2, "program": 5},
		},
		{
			name: "channelAftertouch",
			msg:  []byte{0xD1, 90},
			want: map[string]any{"type": "channelAftertouch", "channel": 1, "pressure": 90},
		},
		{
			name: "polyAftertouch",
			msg:  []byte{0xA0, 62, 77},
			want: map[string]any{"type": "polyAftertouch", "channel": 0, "note": 62, "pressure": 77},
		},
		{
			name: "pitchBend center is zero",
			msg:  []byte{0xE0, 0x00, 0x40}, // 8192 -> 0
			want: map[string]any{"type": "pitchBend", "channel": 0, "value": 0},
		},
		{
			name: "pitchBend minimum",
			msg:  []byte{0xE0, 0x00, 0x00}, // 0 -> -8192
			want: map[string]any{"type": "pitchBend", "channel": 0, "value": -8192},
		},
		{
			name: "pitchBend maximum",
			msg:  []byte{0xE0, 0x7F, 0x7F}, // 16383 -> 8191
			want: map[string]any{"type": "pitchBend", "channel": 0, "value": 8191},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, ok := EncodeMessage(tt.msg)
			if !ok {
				t.Fatalf("EncodeMessage(%v) returned ok=false", tt.msg)
			}
			if !reflect.DeepEqual(got, tt.want) {
				t.Fatalf("EncodeMessage(%v) = %v, want %v", tt.msg, got, tt.want)
			}
		})
	}
}

func TestEncodeMessageUnmodeled(t *testing.T) {
	unmodeled := [][]byte{
		nil,
		{},
		{0x90},         // too short
		{0xF0, 1, 2},   // sysex start (system message)
		{0xF8},         // clock
		{0x40, 60, 60}, // data byte as status
	}
	for _, msg := range unmodeled {
		if _, ok := EncodeMessage(msg); ok {
			t.Errorf("EncodeMessage(%v) = ok, want skipped", msg)
		}
	}
}

func TestDecodeMessage(t *testing.T) {
	tests := []struct {
		name    string
		payload map[string]any
		want    []byte
	}{
		{
			name:    "noteOn",
			payload: map[string]any{"type": "noteOn", "channel": 0, "note": 60, "velocity": 127},
			want:    []byte{0x90, 60, 127},
		},
		{
			name:    "noteOff on channel 3",
			payload: map[string]any{"type": "noteOff", "channel": 3, "note": 60, "velocity": 40},
			want:    []byte{0x83, 60, 40},
		},
		{
			name:    "controlChange",
			payload: map[string]any{"type": "controlChange", "channel": 0, "controller": 7, "value": 64},
			want:    []byte{0xB0, 7, 64},
		},
		{
			name:    "programChange",
			payload: map[string]any{"type": "programChange", "channel": 2, "program": 5},
			want:    []byte{0xC2, 5},
		},
		{
			name:    "channelAftertouch",
			payload: map[string]any{"type": "channelAftertouch", "channel": 1, "pressure": 90},
			want:    []byte{0xD1, 90},
		},
		{
			name:    "polyAftertouch",
			payload: map[string]any{"type": "polyAftertouch", "channel": 0, "note": 62, "pressure": 77},
			want:    []byte{0xA0, 62, 77},
		},
		{
			name:    "pitchBend center",
			payload: map[string]any{"type": "pitchBend", "channel": 0, "value": 0},
			want:    []byte{0xE0, 0x00, 0x40},
		},
		{
			name:    "float64 fields (as decoded from JSON)",
			payload: map[string]any{"type": "noteOn", "channel": float64(0), "note": float64(60), "velocity": float64(127)},
			want:    []byte{0x90, 60, 127},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := DecodeMessage(tt.payload)
			if err != nil {
				t.Fatalf("DecodeMessage(%v) error: %v", tt.payload, err)
			}
			if !reflect.DeepEqual(got, tt.want) {
				t.Fatalf("DecodeMessage(%v) = %v, want %v", tt.payload, got, tt.want)
			}
		})
	}
}

func TestDecodeMessageErrors(t *testing.T) {
	bad := []struct {
		name    string
		payload map[string]any
	}{
		{"missing type", map[string]any{"channel": 0}},
		{"unknown type", map[string]any{"type": "sysex", "channel": 0}},
		{"missing field", map[string]any{"type": "noteOn", "channel": 0, "note": 60}},
		{"channel out of range", map[string]any{"type": "noteOn", "channel": 16, "note": 60, "velocity": 1}},
		{"note out of range", map[string]any{"type": "noteOn", "channel": 0, "note": 200, "velocity": 1}},
		{"non-numeric field", map[string]any{"type": "noteOn", "channel": 0, "note": "x", "velocity": 1}},
		{"pitchBend out of range", map[string]any{"type": "pitchBend", "channel": 0, "value": 9000}},
	}
	for _, tt := range bad {
		t.Run(tt.name, func(t *testing.T) {
			if _, err := DecodeMessage(tt.payload); err == nil {
				t.Fatalf("DecodeMessage(%v) = nil error, want error", tt.payload)
			}
		})
	}
}

// TestRoundTrip confirms encode/decode are inverses for the modeled types.
func TestRoundTrip(t *testing.T) {
	msgs := [][]byte{
		{0x90, 60, 127},
		{0x85, 64, 30},
		{0xB0, 1, 100},
		{0xC1, 12},
		{0xD2, 50},
		{0xA3, 40, 80},
		{0xE0, 0x2A, 0x55},
	}
	for _, msg := range msgs {
		payload, ok := EncodeMessage(msg)
		if !ok {
			t.Fatalf("EncodeMessage(%v) not ok", msg)
		}
		got, err := DecodeMessage(payload)
		if err != nil {
			t.Fatalf("DecodeMessage(%v) error: %v", payload, err)
		}
		if !reflect.DeepEqual(got, msg) {
			t.Fatalf("round trip of %v = %v", msg, got)
		}
	}
}
