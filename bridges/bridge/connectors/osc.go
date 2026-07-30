package connectors

import (
	"context"
	"fmt"
	"log/slog"
	"strconv"
	"sync"

	"github.com/driangle/starfish/bridges/bridge/bridge"
	"github.com/driangle/starfish/sdks/golang/starfish"
)

// OSC connector flags. Listening and sending need distinct config, so the in
// and out paths take different flags: in listens on --in-port, out targets
// --out-host/--out-port.
const (
	flagInPort  = "in-port"
	flagOutHost = "out-host"
	flagOutPort = "out-port"
)

func init() {
	bridge.Register(NewOSC())
}

// oscConnector bridges UDP OSC traffic and a starfish topic. It supports all
// three directions: `in` listens on a UDP port and publishes incoming OSC as
// structured payloads (unpacking bundles into individual messages), `out`
// serializes topic payloads back into OSC sent to a target, and `both` runs the
// two together.
type oscConnector struct {
	// newTransport builds the UDP backend; overridable so tests inject a fake.
	newTransport func() OSCTransport

	mu  sync.Mutex
	in  OSCIn
	out OSCOut
}

// NewOSC returns an OSC connector backed by the real UDP transport.
func NewOSC() *oscConnector {
	return &oscConnector{newTransport: newUDPTransport}
}

// NewOSCWithTransport returns an OSC connector that builds its backend with
// newTransport instead of real sockets. It is the seam for driving the
// connector against a fake — used by the end-to-end integration suite, which
// needs to inject OSC packets without binding UDP ports.
func NewOSCWithTransport(newTransport func() OSCTransport) bridge.Connector {
	return &oscConnector{newTransport: newTransport}
}

func (c *oscConnector) Name() string                   { return "osc" }
func (c *oscConnector) Description() string            { return "bridge OSC over UDP to a starfish topic" }
func (c *oscConnector) Directions() []bridge.Direction { return bridge.AllDirections }

func (c *oscConnector) Flags() []bridge.Flag {
	return []bridge.Flag{
		{Name: flagInPort, Usage: "UDP port to listen on for incoming OSC", Directions: []bridge.Direction{bridge.In}, Required: true},
		{Name: flagOutHost, Usage: "host to send OSC to", Directions: []bridge.Direction{bridge.Out}, Required: true},
		{Name: flagOutPort, Usage: "UDP port to send OSC to", Directions: []bridge.Direction{bridge.Out}, Required: true},
	}
}

// Start opens the socket(s) and wires the active path(s) for the direction. The
// long-running receive work runs in the transport's goroutine, so Start returns
// once wiring is done.
func (c *oscConnector) Start(ctx context.Context, rc bridge.RunContext) error {
	c.mu.Lock()
	defer c.mu.Unlock()

	tr := c.newTransport()
	for _, path := range activePaths(rc.Direction) {
		switch path {
		case bridge.In:
			port, err := parsePort(rc.Flags.String(flagInPort))
			if err != nil {
				return fmt.Errorf("--%s: %w", flagInPort, err)
			}
			if err := c.startIn(ctx, tr, rc.Bridge, rc.Logger, port); err != nil {
				return err
			}
		case bridge.Out:
			host := rc.Flags.String(flagOutHost)
			port, err := parsePort(rc.Flags.String(flagOutPort))
			if err != nil {
				return fmt.Errorf("--%s: %w", flagOutPort, err)
			}
			if err := c.startOut(ctx, tr, rc.Bridge, rc.Logger, host, port); err != nil {
				return err
			}
		}
	}
	return nil
}

// startIn opens the listening socket and publishes every incoming OSC message
// to the topic, unpacking bundles into their constituent messages.
func (c *oscConnector) startIn(ctx context.Context, tr OSCTransport, pub topicPublisher, logger *slog.Logger, port int) error {
	in, err := tr.OpenIn(port)
	if err != nil {
		return err
	}
	c.in = in

	return in.Listen(func(packet []byte) {
		msgs, err := parsePacket(packet)
		if err != nil {
			// malformed or unmodeled packet — skipped, but visible at trace.
			logger.Log(ctx, bridge.LevelTrace, "recv unparseable OSC", "err", err, "bytes", fmt.Sprintf("% X", packet))
			return
		}
		for _, m := range msgs {
			payload := messagePayload(m)
			logger.Debug("recv OSC", "payload", payload)
			if err := pub.Publish(ctx, payload); err != nil {
				logger.Error("publish OSC message", "err", err)
			}
		}
	})
}

// startOut opens the sending socket, subscribes to the topic, and serializes
// each payload into an OSC packet sent to the target.
func (c *oscConnector) startOut(ctx context.Context, tr OSCTransport, sub topicSubscriber, logger *slog.Logger, host string, port int) error {
	out, err := tr.OpenOut(host, port)
	if err != nil {
		return err
	}
	c.out = out

	return sub.Subscribe(ctx, func(frame *starfish.Frame) {
		packet, err := encodePayload(frame.Payload)
		if err != nil {
			logger.Error("encode topic payload", "err", err)
			return
		}
		logger.Debug("send OSC", "payload", frame.Payload, "bytes", len(packet))
		if err := out.Send(packet); err != nil {
			logger.Error("send OSC packet", "err", err)
		}
	})
}

// Stop closes any open sockets. It is safe to call even if Start only partially
// succeeded.
func (c *oscConnector) Stop(context.Context) error {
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
	if len(errs) > 0 {
		return fmt.Errorf("osc shutdown: %v", errs)
	}
	return nil
}

// parsePort parses a UDP port flag value, rejecting non-numbers and out-of-range
// ports.
func parsePort(s string) (int, error) {
	p, err := strconv.Atoi(s)
	if err != nil {
		return 0, fmt.Errorf("invalid port %q", s)
	}
	if p < 1 || p > 65535 {
		return 0, fmt.Errorf("port %d out of range (1-65535)", p)
	}
	return p, nil
}
