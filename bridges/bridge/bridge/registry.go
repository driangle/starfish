package bridge

import (
	"fmt"
	"sort"
)

// registry holds every known connector, keyed by name. Connectors self-register
// from an init() in the connectors package, so adding one never edits core code.
var registry = map[string]Connector{}

// Register adds a connector to the global registry. It panics on a duplicate or
// empty name, since both indicate a programming error at startup.
func Register(c Connector) {
	name := c.Name()
	if name == "" {
		panic("bridge: connector with empty name")
	}
	if _, exists := registry[name]; exists {
		panic(fmt.Sprintf("bridge: connector %q already registered", name))
	}
	registry[name] = c
}

// Lookup returns the connector registered under name.
func Lookup(name string) (Connector, bool) {
	c, ok := registry[name]
	return c, ok
}

// List returns all registered connectors sorted by name.
func List() []Connector {
	out := make([]Connector, 0, len(registry))
	for _, c := range registry {
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name() < out[j].Name() })
	return out
}
