// Package osc_test is the OSC connector's end-to-end integration suite. It runs
// the real connector (real OSC encoding and real Publish/Subscribe over a
// websocket) with a fake UDP transport in place of sockets, against a running
// server.
package osc_test

import (
	"context"
	"encoding/binary"
	"math"
	"testing"

	bt "github.com/driangle/starfish/bridges/bridge/integration/bridgetest"

	"github.com/driangle/starfish/bridges/bridge/bridge"
	"github.com/driangle/starfish/bridges/bridge/connectors"
	"github.com/driangle/starfish/sdks/golang/starfish"
)

const topic = "osc"

// portFlags supplies the OSC connector's in/out ports (the fake transport
// ignores the values, but Start still parses them).
var portFlags = bt.MapFlags{"in-port": "9000", "out-host": "127.0.0.1", "out-port": "9001"}

func newConnector(tr *fakeTransport) bridge.Connector {
	return connectors.NewOSCWithTransport(func() connectors.OSCTransport { return tr })
}

// TestOSCIn drives the in path end-to-end: an OSC message arriving on the UDP
// socket is parsed and published to the topic, where a real SDK client observes
// it.
func TestOSCIn(t *testing.T) {
	url := bt.ServerURL(t)
	ctx := context.Background()
	session := bt.UniqueSession("osc-in")

	peer := bt.NewSDKClient(t, ctx, url, session)
	frames := &bt.FrameCollector{}
	if err := peer.Subscribe(ctx, topic); err != nil {
		t.Fatalf("peer subscribe: %v", err)
	}
	peer.On(starfish.EventFilter{Resource: "topic", Method: "message", Topic: topic}, frames.Add)

	tr := newFakeTransport()
	bt.StartConnector(t, ctx, bt.Run{
		URL: url, Session: session, Topic: topic,
		Direction: bridge.In, Flags: portFlags, Connector: newConnector(tr),
	})
	bt.Settle()

	tr.in.emit(oscFloatMessage("/synth/freq", 440))

	bt.WaitFor(t, "published OSC frame", func() bool { return frames.Len() >= 1 })
	got := frames.First()
	bt.AssertString(t, got, "address", "/synth/freq")
	args, ok := got["args"].([]any)
	if !ok || len(args) != 1 {
		t.Fatalf("payload args = %v, want one element", got["args"])
	}
	arg := args[0].(map[string]any)
	bt.AssertString(t, arg, "type", "f")
	if v, _ := arg["value"].(float64); v != 440 {
		t.Fatalf("arg value = %v, want 440", arg["value"])
	}
}

// TestOSCOut drives the out path end-to-end: a payload published to the topic by
// a real SDK client is serialized and sent to the target as an OSC packet.
func TestOSCOut(t *testing.T) {
	url := bt.ServerURL(t)
	ctx := context.Background()
	session := bt.UniqueSession("osc-out")

	tr := newFakeTransport()
	bt.StartConnector(t, ctx, bt.Run{
		URL: url, Session: session, Topic: topic,
		Direction: bridge.Out, Flags: portFlags, Connector: newConnector(tr),
	})

	peer := bt.NewSDKClient(t, ctx, url, session)
	bt.Settle() // let the bridge's subscription register on the server

	publish(t, ctx, peer, map[string]any{
		"address": "/mix/gain",
		"args":    []any{map[string]any{"type": "f", "value": 0.5}},
	})

	bt.WaitFor(t, "OSC sent to target", func() bool { return len(tr.out.packets()) >= 1 })
	if addr := oscAddress(tr.out.packets()[0]); addr != "/mix/gain" {
		t.Fatalf("target received address %q, want /mix/gain", addr)
	}
}

// TestOSCBoth runs both directions at once: the socket's OSC reaches the topic,
// and topic payloads reach the target, simultaneously.
func TestOSCBoth(t *testing.T) {
	url := bt.ServerURL(t)
	ctx := context.Background()
	session := bt.UniqueSession("osc-both")

	peer := bt.NewSDKClient(t, ctx, url, session)
	frames := &bt.FrameCollector{}
	if err := peer.Subscribe(ctx, topic); err != nil {
		t.Fatalf("peer subscribe: %v", err)
	}
	peer.On(starfish.EventFilter{Resource: "topic", Method: "message", Topic: topic}, frames.Add)

	tr := newFakeTransport()
	bt.StartConnector(t, ctx, bt.Run{
		URL: url, Session: session, Topic: topic,
		Direction: bridge.Both, Flags: portFlags, Connector: newConnector(tr),
	})
	bt.Settle()

	// in: socket -> topic
	tr.in.emit(oscFloatMessage("/in", 1))
	bt.WaitFor(t, "socket OSC reached topic", func() bool { return frames.Len() >= 1 })
	bt.AssertString(t, frames.First(), "address", "/in")

	// out: topic -> target
	publish(t, ctx, peer, map[string]any{
		"address": "/out",
		"args":    []any{map[string]any{"type": "f", "value": 2.0}},
	})
	bt.WaitFor(t, "topic payload reached target", func() bool {
		for _, p := range tr.out.packets() {
			if oscAddress(p) == "/out" {
				return true
			}
		}
		return false
	})
}

func publish(t *testing.T, ctx context.Context, c *starfish.Client, payload map[string]any) {
	t.Helper()
	if err := c.Publish(ctx, topic, payload, nil); err != nil {
		t.Fatalf("peer publish: %v", err)
	}
}

// --- minimal OSC helpers ----------------------------------------------------
//
// The connector's codec is unexported, so the suite builds and inspects wire
// bytes with these small self-contained helpers rather than reaching into it.

// oscFloatMessage builds an OSC message with a single float32 argument.
func oscFloatMessage(addr string, v float32) []byte {
	buf := writeOSCString(nil, addr)
	buf = writeOSCString(buf, ",f")
	return binary.BigEndian.AppendUint32(buf, math.Float32bits(v))
}

// oscAddress reads the address pattern (the leading OSC-string) from a packet.
func oscAddress(packet []byte) string {
	for i, b := range packet {
		if b == 0 {
			return string(packet[:i])
		}
	}
	return string(packet)
}

// writeOSCString appends an OSC-string: bytes, null terminator, null padding to
// the next 4-byte boundary.
func writeOSCString(buf []byte, s string) []byte {
	buf = append(buf, s...)
	buf = append(buf, 0)
	for len(buf)%4 != 0 {
		buf = append(buf, 0)
	}
	return buf
}
