package connectors

import (
	"fmt"
	"io"

	"github.com/driangle/starfish/bridges/bridge/bridge"
)

// This file holds the device-discovery concern: the Prelude hook and the
// listing it prints when --device is omitted, so an operator can see what to
// pass without needing a running starfish server.

// Prelude implements the optional pre-connect hook: when --device is omitted, it
// lists the available MIDI devices and reports handled=true so the CLI exits
// without connecting to starfish.
func (c *midiConnector) Prelude(rc bridge.PreludeContext) (bool, error) {
	if rc.Flags.String(flagDevice) != "" {
		return false, nil
	}
	if err := c.listDevices(rc.Out); err != nil {
		return false, err
	}
	return true, nil
}

// listDevices prints the input and output device names discovered by the driver.
func (c *midiConnector) listDevices(w io.Writer) error {
	drv, err := c.newDriver()
	if err != nil {
		return err
	}
	defer drv.Close()

	ins, err := drv.Ins()
	if err != nil {
		return fmt.Errorf("list MIDI inputs: %w", err)
	}
	outs, err := drv.Outs()
	if err != nil {
		return fmt.Errorf("list MIDI outputs: %w", err)
	}

	fmt.Fprintln(w, "Available MIDI devices (pass one to --device):")
	printDeviceGroup(w, "inputs", ins)
	printDeviceGroup(w, "outputs", outs)
	return nil
}

func printDeviceGroup(w io.Writer, label string, names []string) {
	fmt.Fprintf(w, "  %s:\n", label)
	if len(names) == 0 {
		fmt.Fprintln(w, "    (none)")
		return
	}
	for _, n := range names {
		fmt.Fprintf(w, "    %s\n", n)
	}
}
