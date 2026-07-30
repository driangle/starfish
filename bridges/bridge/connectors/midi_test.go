package connectors

import (
	"bytes"
	"context"
	"io"
	"log/slog"
	"reflect"
	"strings"
	"testing"

	"github.com/driangle/starfish/bridges/bridge/bridge"
	"github.com/driangle/starfish/sdks/golang/starfish"
)

// --- fakes -----------------------------------------------------------------

type fakeDriver struct {
	ins, outs []string
	in        *fakeIn
	out       *fakeOut
	openInErr error
	closed    bool
}

func (d *fakeDriver) Ins() ([]string, error)  { return d.ins, nil }
func (d *fakeDriver) Outs() ([]string, error) { return d.outs, nil }

func (d *fakeDriver) OpenIn(string) (MIDIIn, error) {
	if d.openInErr != nil {
		return nil, d.openInErr
	}
	d.in = &fakeIn{}
	return d.in, nil
}

func (d *fakeDriver) OpenOut(string) (MIDIOut, error) {
	d.out = &fakeOut{}
	return d.out, nil
}

func (d *fakeDriver) Close() error { d.closed = true; return nil }

type fakeIn struct {
	onMsg  func([]byte)
	closed bool
}

func (in *fakeIn) Listen(fn func([]byte)) error { in.onMsg = fn; return nil }
func (in *fakeIn) Close() error                 { in.closed = true; return nil }

// emit simulates the device sending a MIDI message to the listener.
func (in *fakeIn) emit(msg []byte) { in.onMsg(msg) }

type fakeOut struct {
	sent   [][]byte
	closed bool
}

func (out *fakeOut) Send(msg []byte) error { out.sent = append(out.sent, msg); return nil }
func (out *fakeOut) Close() error          { out.closed = true; return nil }

// fakeBridge captures published payloads and records the subscribe handler so a
// test can drive the out path.
type fakeBridge struct {
	published []map[string]any
	handler   func(*starfish.Frame)
}

func (b *fakeBridge) Publish(_ context.Context, payload map[string]any) error {
	b.published = append(b.published, payload)
	return nil
}

func (b *fakeBridge) Subscribe(_ context.Context, handler func(*starfish.Frame)) error {
	b.handler = handler
	return nil
}

// newTestConnector wires the connector to a fake driver. It pre-sets c.drv so
// startIn/startOut can be exercised directly (Start would set it the same way).
func newTestConnector(drv MIDIDriver) *midiConnector {
	return &midiConnector{
		newDriver: func() (MIDIDriver, error) { return drv, nil },
		drv:       drv,
	}
}

func discardLogger() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

// --- tests -----------------------------------------------------------------

// TestInPathPublishes drives the in path: an incoming MIDI note is encoded and
// published to the topic.
func TestInPathPublishes(t *testing.T) {
	drv := &fakeDriver{}
	c := newTestConnector(drv)
	fb := &fakeBridge{}

	if err := c.startIn(context.Background(), fb, discardLogger(), "dev"); err != nil {
		t.Fatalf("startIn: %v", err)
	}

	drv.in.emit([]byte{0x90, 60, 127})
	drv.in.emit([]byte{0xF8}) // clock — unmodeled, should be skipped

	if len(fb.published) != 1 {
		t.Fatalf("published %d messages, want 1", len(fb.published))
	}
	want := map[string]any{"type": "noteOn", "channel": 0, "note": 60, "velocity": 127}
	if !reflect.DeepEqual(fb.published[0], want) {
		t.Fatalf("published = %v, want %v", fb.published[0], want)
	}
}

// TestOutPathSends drives the out path: a topic payload is decoded and sent to
// the device.
func TestOutPathSends(t *testing.T) {
	drv := &fakeDriver{}
	c := newTestConnector(drv)
	fb := &fakeBridge{}

	if err := c.startOut(context.Background(), fb, discardLogger(), "dev"); err != nil {
		t.Fatalf("startOut: %v", err)
	}
	if fb.handler == nil {
		t.Fatal("startOut did not register a subscribe handler")
	}

	fb.handler(&starfish.Frame{Payload: map[string]any{
		"type": "controlChange", "channel": 0, "controller": 7, "value": 100,
	}})
	// A malformed payload must not send anything or panic.
	fb.handler(&starfish.Frame{Payload: map[string]any{"type": "bogus"}})

	if len(drv.out.sent) != 1 {
		t.Fatalf("sent %d messages, want 1", len(drv.out.sent))
	}
	if want := []byte{0xB0, 7, 100}; !bytes.Equal(drv.out.sent[0], want) {
		t.Fatalf("sent = %v, want %v", drv.out.sent[0], want)
	}
}

// TestStartBothOpensBothPorts confirms `both` wires input and output on one
// device and that Stop closes everything.
func TestStartBothCleansUp(t *testing.T) {
	drv := &fakeDriver{}
	c := newTestConnector(drv)

	rc := bridge.RunContext{
		Direction: bridge.Both,
		Flags:     flagsWithDevice("Launchpad"),
		Bridge:    nil, // startIn/startOut use interface locals, exercised elsewhere
		Logger:    discardLogger(),
	}
	// Both path needs a real *bridge.Bridge for Publish/Subscribe; here we only
	// assert port lifecycle, so call the halves directly with a fake bridge.
	fb := &fakeBridge{}
	if err := c.startIn(context.Background(), fb, rc.Logger, "Launchpad"); err != nil {
		t.Fatalf("startIn: %v", err)
	}
	if err := c.startOut(context.Background(), fb, rc.Logger, "Launchpad"); err != nil {
		t.Fatalf("startOut: %v", err)
	}
	c.drv = drv

	if err := c.Stop(context.Background()); err != nil {
		t.Fatalf("Stop: %v", err)
	}
	if !drv.in.closed || !drv.out.closed || !drv.closed {
		t.Fatalf("Stop did not close all resources: in=%v out=%v drv=%v",
			drv.in.closed, drv.out.closed, drv.closed)
	}
}

// TestStartRequiresDevice ensures running without a device is rejected.
func TestStartRequiresDevice(t *testing.T) {
	c := newTestConnector(&fakeDriver{})
	rc := bridge.RunContext{Direction: bridge.In, Flags: flagsWithDevice(""), Logger: discardLogger()}
	if err := c.Start(context.Background(), rc); err == nil {
		t.Fatal("Start without --device = nil error, want error")
	}
}

// TestPreludeListsDevices verifies the omitted-device path lists devices and
// signals the CLI to stop.
func TestPreludeListsDevices(t *testing.T) {
	drv := &fakeDriver{ins: []string{"Launchpad Pro"}, outs: []string{"Launchpad Pro", "IAC Bus 1"}}
	c := newTestConnector(drv)

	var out bytes.Buffer
	handled, err := c.Prelude(bridge.PreludeContext{Flags: flagsWithDevice(""), Out: &out})
	if err != nil {
		t.Fatalf("Prelude: %v", err)
	}
	if !handled {
		t.Fatal("Prelude handled=false, want true when --device omitted")
	}
	got := out.String()
	for _, want := range []string{"Launchpad Pro", "IAC Bus 1", "inputs", "outputs"} {
		if !strings.Contains(got, want) {
			t.Errorf("device listing missing %q; got:\n%s", want, got)
		}
	}
	if !drv.closed {
		t.Error("Prelude did not close the driver")
	}
}

// TestPreludeSkippedWithDevice verifies that supplying a device bypasses the
// listing so the connector runs normally.
func TestPreludeSkippedWithDevice(t *testing.T) {
	c := newTestConnector(&fakeDriver{})
	handled, err := c.Prelude(bridge.PreludeContext{Flags: flagsWithDevice("Launchpad"), Out: io.Discard})
	if err != nil {
		t.Fatalf("Prelude: %v", err)
	}
	if handled {
		t.Fatal("Prelude handled=true with a device set, want false")
	}
}

// flagsWithDevice builds a bridge.Flags exposing just the --device value.
func flagsWithDevice(device string) bridge.Flags {
	return staticFlags{flagDevice: device}
}

type staticFlags map[string]string

func (s staticFlags) String(name string) string { return s[name] }
func (s staticFlags) Bool(string) bool          { return false }
