package connectors

import (
	"fmt"
	"strings"

	"gitlab.com/gomidi/midi/v2/drivers"
	"gitlab.com/gomidi/midi/v2/drivers/rtmididrv"
)

// MIDIDriver is the small port-I/O surface the connector depends on. Keeping it
// behind this interface (rather than reaching for a concrete backend) is what
// lets the connector run against a fake in tests, with no hardware involved.
type MIDIDriver interface {
	Ins() ([]string, error)  // input device names
	Outs() ([]string, error) // output device names
	OpenIn(name string) (MIDIIn, error)
	OpenOut(name string) (MIDIOut, error)
	Close() error
}

// MIDIIn is an open input port. Listen streams every incoming message to fn
// until the port is closed.
type MIDIIn interface {
	Listen(fn func(msg []byte)) error
	Close() error
}

// MIDIOut is an open output port that accepts raw MIDI messages.
type MIDIOut interface {
	Send(msg []byte) error
	Close() error
}

// rtmidiDriver is the production MIDIDriver, backed by rtmidi via gomidi. It is
// the only part of the connector that touches real hardware.
type rtmidiDriver struct {
	drv drivers.Driver
}

// newRTMIDIDriver constructs the real driver. It is the default factory the
// registered connector uses; tests substitute their own.
func newRTMIDIDriver() (MIDIDriver, error) {
	drv, err := rtmididrv.New()
	if err != nil {
		return nil, fmt.Errorf("open MIDI system: %w", err)
	}
	return &rtmidiDriver{drv: drv}, nil
}

func (d *rtmidiDriver) Ins() ([]string, error) {
	ports, err := d.drv.Ins()
	if err != nil {
		return nil, err
	}
	return portNames(len(ports), func(i int) string { return ports[i].String() }), nil
}

func (d *rtmidiDriver) Outs() ([]string, error) {
	ports, err := d.drv.Outs()
	if err != nil {
		return nil, err
	}
	return portNames(len(ports), func(i int) string { return ports[i].String() }), nil
}

func (d *rtmidiDriver) OpenIn(name string) (MIDIIn, error) {
	ports, err := d.drv.Ins()
	if err != nil {
		return nil, err
	}
	for _, p := range ports {
		if matchesPort(p.String(), name) {
			if err := p.Open(); err != nil {
				return nil, fmt.Errorf("open input %q: %w", p.String(), err)
			}
			return &rtmidiIn{port: p}, nil
		}
	}
	return nil, noSuchDevice("input", name, portNames(len(ports), func(i int) string { return ports[i].String() }))
}

func (d *rtmidiDriver) OpenOut(name string) (MIDIOut, error) {
	ports, err := d.drv.Outs()
	if err != nil {
		return nil, err
	}
	for _, p := range ports {
		if matchesPort(p.String(), name) {
			if err := p.Open(); err != nil {
				return nil, fmt.Errorf("open output %q: %w", p.String(), err)
			}
			return &rtmidiOut{port: p}, nil
		}
	}
	return nil, noSuchDevice("output", name, portNames(len(ports), func(i int) string { return ports[i].String() }))
}

func (d *rtmidiDriver) Close() error {
	d.drv.Close()
	return nil
}

// rtmidiIn adapts a gomidi input port to MIDIIn.
type rtmidiIn struct {
	port drivers.In
	stop func()
}

func (in *rtmidiIn) Listen(fn func(msg []byte)) error {
	stop, err := in.port.Listen(func(msg []byte, _ int32) { fn(msg) }, drivers.ListenConfig{})
	if err != nil {
		return err
	}
	in.stop = stop
	return nil
}

func (in *rtmidiIn) Close() error {
	if in.stop != nil {
		in.stop()
	}
	return in.port.Close()
}

// rtmidiOut adapts a gomidi output port to MIDIOut.
type rtmidiOut struct {
	port drivers.Out
}

func (out *rtmidiOut) Send(msg []byte) error { return out.port.Send(msg) }
func (out *rtmidiOut) Close() error          { return out.port.Close() }

// matchesPort reports whether a device name matches the requested selector.
// Matching is exact first, then a case-insensitive substring so operators can
// pass a memorable fragment (e.g. "Launchpad") of a longer OS port name.
func matchesPort(portName, want string) bool {
	if portName == want {
		return true
	}
	return strings.Contains(strings.ToLower(portName), strings.ToLower(want))
}

// portNames materializes port names from a count + accessor, avoiding a
// dependency on the concrete slice type.
func portNames(n int, at func(int) string) []string {
	names := make([]string, n)
	for i := range names {
		names[i] = at(i)
	}
	return names
}

// noSuchDevice builds an error listing the available ports to guide the user.
func noSuchDevice(kind, want string, available []string) error {
	if len(available) == 0 {
		return fmt.Errorf("no %s MIDI device matching %q (no %s devices found)", kind, want, kind)
	}
	return fmt.Errorf("no %s MIDI device matching %q; available: %s", kind, want, strings.Join(available, ", "))
}
