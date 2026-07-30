// Package connectors is the home for protocol connectors (MIDI, OSC, MQTT,
// DMX/Art-Net, Serial). Each connector lives in its own file, implements
// bridge.Connector, and self-registers from an init() via bridge.Register, so
// adding one requires no changes to the core CLI. main.go blank-imports this
// package so those init() functions run.
//
// The sibling tasks add the connector files; this package is intentionally
// empty for now.
package connectors
