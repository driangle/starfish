// Command starfish-bridge proxies external signal protocols (MIDI, OSC, MQTT,
// DMX/Art-Net, Serial) in and out of starfish topics.
//
//	starfish-bridge <connector> <in|out|both> --server <url> --session <name> --topic <t> [flags]
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/driangle/starfish/bridges/bridge/bridge"
	_ "github.com/driangle/starfish/bridges/bridge/connectors" // register connectors
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintf(os.Stderr, "error: %v\n", err)
		fmt.Fprintln(os.Stderr, "run 'starfish-bridge --help' for usage")
		os.Exit(2)
	}
}

func run(args []string) error {
	inv, err := bridge.Parse(args)
	if errors.Is(err, bridge.ErrGlobalHelp) {
		bridge.GlobalHelp(os.Stdout)
		return nil
	}
	if err != nil {
		return err
	}

	conn, ok := bridge.Lookup(inv.Connector)
	if !ok {
		return fmt.Errorf("unknown connector %q; run 'starfish-bridge --help' to list connectors", inv.Connector)
	}

	if inv.ConnectorHelp {
		bridge.ConnectorHelp(os.Stdout, conn)
		return nil
	}

	if !bridge.Supports(conn, inv.Direction) {
		return fmt.Errorf("connector %q does not support direction %q", conn.Name(), inv.Direction)
	}

	fs, err := bridge.BuildFlagSet(conn.Flags(), inv.FlagArgs)
	if err != nil {
		return err
	}
	if err := fs.Validate(inv.Direction); err != nil {
		return err
	}

	return runConnector(conn, inv.Direction, fs.Values)
}

// runConnector connects to starfish, starts the connector, and blocks until an
// interrupt, then shuts down cleanly.
func runConnector(conn bridge.Connector, dir bridge.Direction, flags bridge.Flags) error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	connectCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	br, err := bridge.Connect(connectCtx, bridge.CommonConfigFrom(flags))
	if err != nil {
		return fmt.Errorf("connect to starfish: %w", err)
	}
	defer br.Close()

	logger := log.New(os.Stderr, "["+conn.Name()+"] ", log.LstdFlags)
	rc := bridge.RunContext{Direction: dir, Flags: flags, Bridge: br, Logger: logger}
	if err := conn.Start(ctx, rc); err != nil {
		return fmt.Errorf("start %s connector: %w", conn.Name(), err)
	}
	logger.Printf("bridging direction %q (press Ctrl-C to stop)", dir)

	<-ctx.Done()
	logger.Println("shutting down")

	stopCtx, cancelStop := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancelStop()
	return conn.Stop(stopCtx)
}
