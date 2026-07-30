// Package midi_test is the MIDI connector's end-to-end integration suite. It
// runs the real connector (real payload encoding and real Publish/Subscribe over
// a websocket) with a fake driver in place of hardware, against a running server.
package midi_test

import (
	"bytes"
	"context"
	"testing"

	bt "github.com/driangle/starfish/bridges/bridge/integration/bridgetest"

	"github.com/driangle/starfish/bridges/bridge/bridge"
	"github.com/driangle/starfish/bridges/bridge/connectors"
	"github.com/driangle/starfish/sdks/golang/starfish"
)

const topic = "midi"

// deviceFlags selects the fake device the connector opens.
var deviceFlags = bt.MapFlags{"device": "Fake"}

func newConnector(drv *fakeDriver) bridge.Connector {
	return connectors.NewWithDriver(func() (connectors.MIDIDriver, error) { return drv, nil })
}

// TestMIDIIn drives the in path end-to-end: a MIDI note arriving at the device
// is encoded and published to the topic, where a real SDK client observes it.
func TestMIDIIn(t *testing.T) {
	url := bt.ServerURL(t)
	ctx := context.Background()
	session := bt.UniqueSession("midi-in")

	peer := bt.NewSDKClient(t, ctx, url, session)
	frames := &bt.FrameCollector{}
	if err := peer.Subscribe(ctx, topic); err != nil {
		t.Fatalf("peer subscribe: %v", err)
	}
	peer.On(starfish.EventFilter{Resource: "topic", Method: "message", Topic: topic}, frames.Add)

	drv := newFakeDriver()
	bt.StartConnector(t, ctx, bt.Run{
		URL: url, Session: session, Topic: topic,
		Direction: bridge.In, Flags: deviceFlags, Connector: newConnector(drv),
	})
	bt.Settle()

	drv.in.emit([]byte{0x90, 60, 127}) // noteOn C4, full velocity

	bt.WaitFor(t, "published noteOn frame", func() bool { return frames.Len() >= 1 })
	got := frames.First()
	bt.AssertString(t, got, "type", "noteOn")
	bt.AssertNum(t, got, "channel", 0)
	bt.AssertNum(t, got, "note", 60)
	bt.AssertNum(t, got, "velocity", 127)
}

// TestMIDIOut drives the out path end-to-end: a payload published to the topic
// by a real SDK client is decoded and sent to the device as MIDI bytes.
func TestMIDIOut(t *testing.T) {
	url := bt.ServerURL(t)
	ctx := context.Background()
	session := bt.UniqueSession("midi-out")

	drv := newFakeDriver()
	bt.StartConnector(t, ctx, bt.Run{
		URL: url, Session: session, Topic: topic,
		Direction: bridge.Out, Flags: deviceFlags, Connector: newConnector(drv),
	})

	peer := bt.NewSDKClient(t, ctx, url, session)
	bt.Settle() // let the bridge's subscription register on the server

	publish(t, ctx, peer, map[string]any{
		"type": "controlChange", "channel": 0, "controller": 7, "value": 64,
	})

	bt.WaitFor(t, "MIDI sent to device", func() bool { return len(drv.out.messages()) >= 1 })
	if want := []byte{0xB0, 7, 64}; !bytes.Equal(drv.out.messages()[0], want) {
		t.Fatalf("device received %v, want %v", drv.out.messages()[0], want)
	}
}

// TestMIDIBoth runs both directions on one device: the device's MIDI reaches the
// topic, and topic payloads reach the device, simultaneously.
func TestMIDIBoth(t *testing.T) {
	url := bt.ServerURL(t)
	ctx := context.Background()
	session := bt.UniqueSession("midi-both")

	peer := bt.NewSDKClient(t, ctx, url, session)
	frames := &bt.FrameCollector{}
	if err := peer.Subscribe(ctx, topic); err != nil {
		t.Fatalf("peer subscribe: %v", err)
	}
	peer.On(starfish.EventFilter{Resource: "topic", Method: "message", Topic: topic}, frames.Add)

	drv := newFakeDriver()
	bt.StartConnector(t, ctx, bt.Run{
		URL: url, Session: session, Topic: topic,
		Direction: bridge.Both, Flags: deviceFlags, Connector: newConnector(drv),
	})
	bt.Settle()

	// in: device -> topic
	drv.in.emit([]byte{0x91, 64, 100}) // noteOn E4 on channel 1
	bt.WaitFor(t, "device MIDI reached topic", func() bool { return frames.Len() >= 1 })
	got := frames.First()
	bt.AssertString(t, got, "type", "noteOn")
	bt.AssertNum(t, got, "channel", 1)
	bt.AssertNum(t, got, "note", 64)

	// out: topic -> device
	publish(t, ctx, peer, map[string]any{"type": "noteOff", "channel": 0, "note": 60, "velocity": 0})
	bt.WaitFor(t, "topic payload reached device", func() bool {
		return containsMessage(drv.out.messages(), []byte{0x80, 60, 0})
	})
}

// TestBridgeIdentity confirms the bridge advertises itself in presence with
// connector/direction/topic metadata, so a subscriber can resolve a frame's
// source without the payload carrying any of it.
func TestBridgeIdentity(t *testing.T) {
	url := bt.ServerURL(t)
	ctx := context.Background()
	session := bt.UniqueSession("midi-identity")

	peer := bt.NewSDKClient(t, ctx, url, session)

	bt.StartConnector(t, ctx, bt.Run{
		URL: url, Session: session, Topic: topic,
		Direction: bridge.In, Flags: deviceFlags, Connector: newConnector(newFakeDriver()),
	})

	var found starfish.ClientInfo
	bt.WaitFor(t, "bridge in the session roster", func() bool {
		for _, c := range peer.Clients() {
			if c.Role == "bridge" {
				found = c
				return true
			}
		}
		return false
	})

	meta := found.Meta
	if meta["connector"] != "midi" || meta["direction"] != "in" || meta["topic"] != topic {
		t.Fatalf("bridge presence meta = %v, want connector=midi direction=in topic=%s", meta, topic)
	}
}

func publish(t *testing.T, ctx context.Context, c *starfish.Client, payload map[string]any) {
	t.Helper()
	if err := c.Publish(ctx, topic, payload, nil); err != nil {
		t.Fatalf("peer publish: %v", err)
	}
}

func containsMessage(msgs [][]byte, want []byte) bool {
	for _, m := range msgs {
		if bytes.Equal(m, want) {
			return true
		}
	}
	return false
}
