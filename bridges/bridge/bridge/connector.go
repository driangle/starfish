// Package bridge holds the reusable core of the starfish-bridge CLI: the
// Connector extension point, the direction/flag model, argument parsing and
// validation, help rendering, and the shared starfish connection. Protocol
// connectors live in the connectors package and depend only on this one.
package bridge

import (
	"context"
	"io"
	"log/slog"
)

// Direction states which way signals flow, always relative to starfish.
//
//	in   external endpoint -> starfish topic  (runs the publish path)
//	out  starfish topic     -> external       (runs the subscribe path)
//	both external          <-> starfish       (runs both paths)
type Direction string

const (
	In   Direction = "in"
	Out  Direction = "out"
	Both Direction = "both"
)

// AllDirections is the set a fully bidirectional connector supports.
var AllDirections = []Direction{In, Out, Both}

// ParseDirection returns the Direction for a token, or ok=false if the token is
// not one of in/out/both.
func ParseDirection(s string) (Direction, bool) {
	switch Direction(s) {
	case In, Out, Both:
		return Direction(s), true
	default:
		return "", false
	}
}

// activePaths reports the one-way paths a direction runs. "both" runs both.
func (d Direction) activePaths() []Direction {
	switch d {
	case Both:
		return []Direction{In, Out}
	default:
		return []Direction{d}
	}
}

// Flag declares one connector-specific option. Connectors describe their flags
// as data; the core builds the parser, renders help, and validates. A flag is
// relevant only to the directions in Directions (empty means every direction).
type Flag struct {
	Name       string      // "host" => --host ; "out-host" => --out-host
	Usage      string      // one-line help text
	Required   bool        // required when the chosen direction activates it
	Directions []Direction // directions this flag applies to; empty = all
	Default    string      // default value (string flags only)
	Bool       bool        // presence-only boolean flag (no value)
}

// appliesTo reports whether the flag is relevant to any of the given active
// paths. A flag with no Directions applies to everything.
func (f Flag) appliesTo(paths []Direction) bool {
	if len(f.Directions) == 0 {
		return true
	}
	for _, want := range f.Directions {
		for _, p := range paths {
			if want == p || want == Both {
				return true
			}
		}
	}
	return false
}

// Flags exposes resolved flag values to a connector at start time. Only the
// connector's own flag names are meaningful to it; common flags are handled by
// the core.
type Flags interface {
	String(name string) string
	Bool(name string) bool
}

// RunContext is everything a connector needs to run: the chosen direction, its
// resolved flags, the shared starfish connection, and a logger.
type RunContext struct {
	Direction Direction
	Flags     Flags
	Bridge    *Bridge
	Logger    *slog.Logger
}

// Connector is the single extension point. Adding a protocol means implementing
// this interface and registering it (see Register) — no changes to core CLI
// logic. Direction is expressed here so a connector advertises and implements
// in, out, or both.
type Connector interface {
	Name() string
	Description() string
	Directions() []Direction // which of in/out/both this connector supports
	Flags() []Flag           // connector-specific flags (data only)

	// Start wires the active path(s) for rc.Direction and returns once setup is
	// done; long-running work happens in goroutines it launches.
	Start(ctx context.Context, rc RunContext) error
	// Stop releases resources (ports, sockets) on shutdown.
	Stop(ctx context.Context) error
}

// PreludeContext is what a Prelude hook receives: the chosen direction, the
// parsed (but not yet validated) flags, and where to write operator-facing
// output.
type PreludeContext struct {
	Direction Direction
	Flags     Flags
	Out       io.Writer
}

// Prelude is an optional Connector capability. When implemented, it runs before
// the starfish connection is established and before flag validation, giving a
// connector a chance to fully handle the invocation on its own — for example,
// listing the available devices when a selection flag is omitted. Returning
// handled=true stops the CLI cleanly (exit 0) without connecting.
type Prelude interface {
	Prelude(rc PreludeContext) (handled bool, err error)
}

// Supports reports whether the connector advertises the given direction.
func Supports(c Connector, d Direction) bool {
	for _, s := range c.Directions() {
		if s == d {
			return true
		}
	}
	return false
}
