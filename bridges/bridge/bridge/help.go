package bridge

import (
	"fmt"
	"io"
	"strings"
	"text/tabwriter"
)

// GlobalHelp writes top-level usage: the invocation shape, the registered
// connectors, and the common flags.
func GlobalHelp(w io.Writer) {
	fmt.Fprintln(w, "starfish-bridge — proxy external signals in and out of starfish topics")
	fmt.Fprintln(w)
	fmt.Fprintln(w, "Usage:")
	fmt.Fprintln(w, "  starfish-bridge <connector> <in|out|both> [flags]")
	fmt.Fprintln(w)
	fmt.Fprintln(w, "Direction is relative to starfish:")
	fmt.Fprintln(w, "  in    external endpoint -> starfish topic   (ingest)")
	fmt.Fprintln(w, "  out   starfish topic     -> external        (drive)")
	fmt.Fprintln(w, "  both  external          <-> starfish        (bidirectional)")

	fmt.Fprintln(w)
	fmt.Fprintln(w, "Connectors:")
	conns := List()
	if len(conns) == 0 {
		fmt.Fprintln(w, "  (none registered yet)")
	} else {
		tw := tabwriter.NewWriter(w, 0, 0, 2, ' ', 0)
		for _, c := range conns {
			fmt.Fprintf(tw, "  %s\t%s\t[%s]\n", c.Name(), c.Description(), joinDirections(c.Directions()))
		}
		tw.Flush()
	}

	fmt.Fprintln(w)
	fmt.Fprintln(w, "Common flags:")
	writeFlagTable(w, CommonFlags())
	fmt.Fprintln(w)
	fmt.Fprintln(w, "Run 'starfish-bridge <connector> --help' for a connector's directions and flags.")
}

// ConnectorHelp writes usage for a single connector: its supported directions
// and the flags relevant to each.
func ConnectorHelp(w io.Writer, c Connector) {
	fmt.Fprintf(w, "%s — %s\n", c.Name(), c.Description())
	fmt.Fprintln(w)
	fmt.Fprintf(w, "Usage:\n  starfish-bridge %s <%s> [flags]\n", c.Name(), joinDirections(c.Directions()))

	fmt.Fprintln(w)
	fmt.Fprintln(w, "Common flags:")
	writeFlagTable(w, CommonFlags())

	if len(c.Flags()) > 0 {
		fmt.Fprintln(w)
		fmt.Fprintf(w, "%s flags:\n", c.Name())
		writeFlagTable(w, c.Flags())
	}
}

// writeFlagTable renders flags aligned, annotating which directions each
// applies to and whether it is required.
func writeFlagTable(w io.Writer, flags []Flag) {
	tw := tabwriter.NewWriter(w, 0, 0, 2, ' ', 0)
	for _, f := range flags {
		name := "--" + f.Name
		if !f.Bool {
			name += " <value>"
		}
		notes := f.Usage
		if len(f.Directions) > 0 {
			notes += fmt.Sprintf(" (%s)", joinDirections(f.Directions))
		}
		if f.Required {
			notes += " [required]"
		} else if f.Default != "" {
			notes += fmt.Sprintf(" [default: %s]", f.Default)
		}
		fmt.Fprintf(tw, "  %s\t%s\n", name, notes)
	}
	tw.Flush()
}

func joinDirections(dirs []Direction) string {
	parts := make([]string, len(dirs))
	for i, d := range dirs {
		parts[i] = string(d)
	}
	return strings.Join(parts, "|")
}
