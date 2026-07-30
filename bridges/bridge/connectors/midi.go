package connectors

import (
	"context"
	"fmt"
	"log/slog"
	"sync"

	"github.com/driangle/starfish/bridges/bridge/bridge"
	"github.com/driangle/starfish/sdks/golang/starfish"
)

// flagDevice selects the MIDI device by name (or a substring of it). When it is
// omitted, the connector lists available devices and exits instead of running.
const flagDevice = "device"

func init() {
	bridge.Register(New())
}

// midiConnector bridges a hardware MIDI device and a starfish topic. It supports
// all three directions: `in` publishes incoming MIDI as structured payloads,
// `out` turns topic payloads back into MIDI, and `both` runs the two together on
// one device.
type midiConnector struct {
	// newDriver builds the MIDI backend; overridable so tests inject a fake.
	newDriver func() (MIDIDriver, error)

	mu  sync.Mutex
	drv MIDIDriver
	in  MIDIIn
	out MIDIOut
}

// topicPublisher and topicSubscriber are the slices of the shared bridge the
// connector actually uses. Depending on them (rather than the concrete
// *bridge.Bridge) keeps the in/out paths testable with fakes. *bridge.Bridge
// satisfies both.
type topicPublisher interface {
	Publish(ctx context.Context, payload map[string]any) error
}

type topicSubscriber interface {
	Subscribe(ctx context.Context, handler func(*starfish.Frame)) error
}

// New returns a MIDI connector backed by the real rtmidi driver.
func New() *midiConnector {
	return &midiConnector{newDriver: newRTMIDIDriver}
}

// NewWithDriver returns a MIDI connector that builds its backend with newDriver
// instead of the real rtmidi driver. It is the seam for driving the connector
// against a fake device — used by the end-to-end integration suite, which needs
// to inject MIDI without hardware.
func NewWithDriver(newDriver func() (MIDIDriver, error)) bridge.Connector {
	return &midiConnector{newDriver: newDriver}
}

func (c *midiConnector) Name() string                   { return "midi" }
func (c *midiConnector) Description() string            { return "bridge a MIDI device to a starfish topic" }
func (c *midiConnector) Directions() []bridge.Direction { return bridge.AllDirections }

func (c *midiConnector) Flags() []bridge.Flag {
	return []bridge.Flag{
		{Name: flagDevice, Usage: "MIDI device name or substring (omit to list devices)"},
	}
}

// Start opens the device and wires the active path(s) for the direction. The
// long-running work (listening / subscribing) runs in the driver's own
// goroutines, so Start returns once wiring is done.
func (c *midiConnector) Start(ctx context.Context, rc bridge.RunContext) error {
	device := rc.Flags.String(flagDevice)
	if device == "" {
		return fmt.Errorf("--%s is required to run (omit it to list devices)", flagDevice)
	}

	c.mu.Lock()
	defer c.mu.Unlock()

	drv, err := c.newDriver()
	if err != nil {
		return err
	}
	c.drv = drv

	for _, path := range activePaths(rc.Direction) {
		switch path {
		case bridge.In:
			if err := c.startIn(ctx, rc.Bridge, rc.Logger, device); err != nil {
				return err
			}
		case bridge.Out:
			if err := c.startOut(ctx, rc.Bridge, rc.Logger, device); err != nil {
				return err
			}
		}
	}
	return nil
}

// startIn opens the device input and publishes every incoming MIDI message that
// maps to a known type onto the topic.
func (c *midiConnector) startIn(ctx context.Context, pub topicPublisher, logger *slog.Logger, device string) error {
	in, err := c.drv.OpenIn(device)
	if err != nil {
		return err
	}
	c.in = in

	return in.Listen(func(msg []byte) {
		payload, ok := EncodeMessage(msg)
		if !ok {
			// unmodeled message (sysex, clock, …) — skipped, but visible at trace.
			logger.Log(ctx, bridge.LevelTrace, "recv unmodeled MIDI", "bytes", fmt.Sprintf("% X", msg))
			return
		}
		logger.Debug("recv MIDI", "payload", payload)
		if err := pub.Publish(ctx, payload); err != nil {
			logger.Error("publish MIDI message", "err", err)
		}
	})
}

// startOut subscribes to the topic and translates each payload into a MIDI
// message sent to the device.
func (c *midiConnector) startOut(ctx context.Context, sub topicSubscriber, logger *slog.Logger, device string) error {
	out, err := c.drv.OpenOut(device)
	if err != nil {
		return err
	}
	c.out = out

	return sub.Subscribe(ctx, func(frame *starfish.Frame) {
		msg, err := DecodeMessage(frame.Payload)
		if err != nil {
			logger.Error("decode topic payload", "err", err)
			return
		}
		logger.Debug("send MIDI", "payload", frame.Payload, "bytes", fmt.Sprintf("% X", msg))
		if err := out.Send(msg); err != nil {
			logger.Error("send MIDI message", "err", err)
		}
	})
}

// Stop closes any open ports and the driver. It is safe to call even if Start
// only partially succeeded.
func (c *midiConnector) Stop(context.Context) error {
	c.mu.Lock()
	defer c.mu.Unlock()

	var errs []error
	if c.in != nil {
		if err := c.in.Close(); err != nil {
			errs = append(errs, err)
		}
		c.in = nil
	}
	if c.out != nil {
		if err := c.out.Close(); err != nil {
			errs = append(errs, err)
		}
		c.out = nil
	}
	if c.drv != nil {
		if err := c.drv.Close(); err != nil {
			errs = append(errs, err)
		}
		c.drv = nil
	}
	if len(errs) > 0 {
		return fmt.Errorf("midi shutdown: %v", errs)
	}
	return nil
}

// activePaths mirrors the core's direction→paths expansion for local use.
func activePaths(d bridge.Direction) []bridge.Direction {
	if d == bridge.Both {
		return []bridge.Direction{bridge.In, bridge.Out}
	}
	return []bridge.Direction{d}
}
