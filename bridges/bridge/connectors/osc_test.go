package connectors

import (
	"context"
	"testing"

	"github.com/driangle/starfish/bridges/bridge/bridge"
	"github.com/driangle/starfish/sdks/golang/starfish"
)

// --- fake transport --------------------------------------------------------

type fakeTransport struct {
	in  *fakeOSCIn
	out *fakeOSCOut
}

func (t *fakeTransport) OpenIn(int) (OSCIn, error) {
	t.in = &fakeOSCIn{}
	return t.in, nil
}

func (t *fakeTransport) OpenOut(string, int) (OSCOut, error) {
	t.out = &fakeOSCOut{}
	return t.out, nil
}

type fakeOSCIn struct {
	onPacket func([]byte)
	closed   bool
}

func (in *fakeOSCIn) Listen(fn func([]byte)) error { in.onPacket = fn; return nil }
func (in *fakeOSCIn) Close() error                 { in.closed = true; return nil }

// emit simulates a datagram arriving on the listening socket.
func (in *fakeOSCIn) emit(packet []byte) { in.onPacket(packet) }

type fakeOSCOut struct {
	sent   [][]byte
	closed bool
}

func (out *fakeOSCOut) Send(packet []byte) error { out.sent = append(out.sent, packet); return nil }
func (out *fakeOSCOut) Close() error             { out.closed = true; return nil }

// newTestOSCConnector wires the connector to a fake transport.
func newTestOSCConnector(tr OSCTransport) *oscConnector {
	return &oscConnector{newTransport: func() OSCTransport { return tr }}
}

// --- tests -----------------------------------------------------------------

// TestOSCInPathPublishes drives the in path: an incoming OSC packet is parsed and
// published to the topic.
func TestOSCInPathPublishes(t *testing.T) {
	tr := &fakeTransport{}
	c := newTestOSCConnector(tr)
	fb := &fakeBridge{}

	if err := c.startIn(context.Background(), tr, fb, discardLogger(), 9000); err != nil {
		t.Fatalf("startIn: %v", err)
	}

	packet, _ := encodeMessage(oscMessage{Address: "/synth/freq", Args: []oscArg{{Type: oscFloat32, Value: float32(440)}}})
	tr.in.emit(packet)
	tr.in.emit([]byte{0x01, 0x02}) // malformed — skipped, no publish

	if len(fb.published) != 1 {
		t.Fatalf("published %d messages, want 1", len(fb.published))
	}
	got := fb.published[0]
	if got["address"] != "/synth/freq" {
		t.Fatalf("published address = %v, want /synth/freq", got["address"])
	}
}

// TestOSCInPathUnpacksBundle confirms a bundle publishes one payload per message.
func TestOSCInPathUnpacksBundle(t *testing.T) {
	tr := &fakeTransport{}
	c := newTestOSCConnector(tr)
	fb := &fakeBridge{}

	if err := c.startIn(context.Background(), tr, fb, discardLogger(), 9000); err != nil {
		t.Fatalf("startIn: %v", err)
	}

	m1, _ := encodeMessage(oscMessage{Address: "/one", Args: []oscArg{{Type: oscInt32, Value: int32(1)}}})
	m2, _ := encodeMessage(oscMessage{Address: "/two", Args: []oscArg{{Type: oscInt32, Value: int32(2)}}})
	tr.in.emit(encodeBundle(immediateTimetag, [][]byte{m1, m2}))

	if len(fb.published) != 2 {
		t.Fatalf("published %d messages, want 2 (bundle unpacked)", len(fb.published))
	}
	if fb.published[0]["address"] != "/one" || fb.published[1]["address"] != "/two" {
		t.Fatalf("published addresses = %v, %v, want /one, /two", fb.published[0]["address"], fb.published[1]["address"])
	}
}

// TestOSCOutPathSends drives the out path: a topic payload is serialized to OSC
// and sent to the target.
func TestOSCOutPathSends(t *testing.T) {
	tr := &fakeTransport{}
	c := newTestOSCConnector(tr)
	fb := &fakeBridge{}

	if err := c.startOut(context.Background(), tr, fb, discardLogger(), "127.0.0.1", 9000); err != nil {
		t.Fatalf("startOut: %v", err)
	}
	if fb.handler == nil {
		t.Fatal("startOut did not register a subscribe handler")
	}

	fb.handler(&starfish.Frame{Payload: map[string]any{
		"address": "/mix/gain",
		"args":    []any{map[string]any{"type": "f", "value": float64(0.5)}},
	}})
	// A malformed payload must not send anything or panic.
	fb.handler(&starfish.Frame{Payload: map[string]any{"nope": true}})

	if len(tr.out.sent) != 1 {
		t.Fatalf("sent %d packets, want 1", len(tr.out.sent))
	}
	msgs, err := parsePacket(tr.out.sent[0])
	if err != nil {
		t.Fatalf("parse sent packet: %v", err)
	}
	if msgs[0].Address != "/mix/gain" {
		t.Fatalf("sent address = %v, want /mix/gain", msgs[0].Address)
	}
}

// TestOSCStartBothCleansUp confirms `both` wires input and output and that Stop
// closes both sockets.
func TestOSCStartBothCleansUp(t *testing.T) {
	tr := &fakeTransport{}
	c := newTestOSCConnector(tr)
	fb := &fakeBridge{}

	if err := c.startIn(context.Background(), tr, fb, discardLogger(), 9000); err != nil {
		t.Fatalf("startIn: %v", err)
	}
	if err := c.startOut(context.Background(), tr, fb, discardLogger(), "127.0.0.1", 9001); err != nil {
		t.Fatalf("startOut: %v", err)
	}

	if err := c.Stop(context.Background()); err != nil {
		t.Fatalf("Stop: %v", err)
	}
	if !tr.in.closed || !tr.out.closed {
		t.Fatalf("Stop did not close all sockets: in=%v out=%v", tr.in.closed, tr.out.closed)
	}
}

// TestOSCStartRejectsBadPort ensures an out-of-range port flag fails Start.
func TestOSCStartRejectsBadPort(t *testing.T) {
	c := newTestOSCConnector(&fakeTransport{})
	rc := bridge.RunContext{
		Direction: bridge.In,
		Flags:     staticFlags{flagInPort: "70000"},
		Logger:    discardLogger(),
	}
	if err := c.Start(context.Background(), rc); err == nil {
		t.Fatal("Start with port 70000 = nil error, want error")
	}
}

// TestParsePort covers the port flag parser directly.
func TestParsePort(t *testing.T) {
	if _, err := parsePort("9000"); err != nil {
		t.Errorf("parsePort(9000): %v", err)
	}
	for _, bad := range []string{"", "abc", "0", "-1", "65536"} {
		if _, err := parsePort(bad); err == nil {
			t.Errorf("parsePort(%q) = nil error, want error", bad)
		}
	}
}
