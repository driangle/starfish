package bridge

import (
	"strings"
	"testing"
)

func TestGlobalHelp(t *testing.T) {
	var b strings.Builder
	GlobalHelp(&b)
	out := b.String()
	for _, want := range []string{"Usage:", "<connector> <in|out|both>", "--server", "Connectors:"} {
		if !strings.Contains(out, want) {
			t.Fatalf("global help missing %q; got:\n%s", want, out)
		}
	}
}

func TestConnectorHelp(t *testing.T) {
	c := &fakeConnector{
		name: "midi",
		dirs: []Direction{In, Out, Both},
		flags: []Flag{
			{Name: "port", Usage: "MIDI port name", Directions: []Direction{In}},
			{Name: "out-port", Usage: "output MIDI port", Directions: []Direction{Out}},
		},
	}
	var b strings.Builder
	ConnectorHelp(&b, c)
	out := b.String()
	for _, want := range []string{"midi", "in|out|both", "--port", "(in)", "--out-port", "(out)", "Common flags:"} {
		if !strings.Contains(out, want) {
			t.Fatalf("connector help missing %q; got:\n%s", want, out)
		}
	}
}
