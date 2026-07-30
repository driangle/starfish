package bridge

import (
	"errors"
	"fmt"
)

// ErrGlobalHelp is returned by Parse when the invocation asks for top-level
// help (no args, or a leading -h/--help). Callers should print the global help
// and exit 0.
var ErrGlobalHelp = errors.New("bridge: show global help")

// Invocation is the result of splitting the command line into its two-level
// positional structure plus the remaining flag arguments.
type Invocation struct {
	Connector     string    // the connector name (first positional)
	Direction     Direction // the direction (second positional), unset if ConnectorHelp
	ConnectorHelp bool      // true when the user asked for <connector> --help
	FlagArgs      []string  // everything after the direction, for the flag parser
}

// isHelp reports whether an argument requests help.
func isHelp(arg string) bool {
	return arg == "-h" || arg == "--help"
}

// Parse splits args (os.Args[1:]) into a connector, a required direction, and
// the remaining flags. It enforces the <connector> <direction> shape:
//
//   - no args, or a leading help flag        -> ErrGlobalHelp
//   - <connector> with a help flag anywhere  -> Invocation{ConnectorHelp: true}
//   - <connector> with no direction          -> error
//   - <connector> <bad-direction>            -> error
func Parse(args []string) (*Invocation, error) {
	if len(args) == 0 || isHelp(args[0]) {
		return nil, ErrGlobalHelp
	}

	connector := args[0]
	rest := args[1:]

	// `<connector> --help` (help flag before a direction) shows connector help.
	if len(rest) == 0 || isHelp(rest[0]) {
		if len(rest) == 0 {
			return nil, fmt.Errorf("connector %q needs a direction: one of in, out, both", connector)
		}
		return &Invocation{Connector: connector, ConnectorHelp: true}, nil
	}

	dirTok := rest[0]
	dir, ok := ParseDirection(dirTok)
	if !ok {
		return nil, fmt.Errorf("invalid direction %q for connector %q: use one of in, out, both", dirTok, connector)
	}

	return &Invocation{
		Connector: connector,
		Direction: dir,
		FlagArgs:  rest[1:],
	}, nil
}
