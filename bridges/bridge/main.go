// Command starfish-bridge proxies external signal protocols (MIDI, OSC, MQTT,
// DMX/Art-Net, Serial) in and out of starfish topics.
//
//	starfish-bridge <connector> <in|out|both> --server <url> [--project <p>] (--session <name> | --policy <p>) --topic <t> [flags]
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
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

	// A connector may fully handle the invocation before we connect — e.g.
	// listing devices when a selection flag is omitted. This runs before
	// validation so `starfish-bridge midi in` (no server/topic) can still list.
	if p, ok := conn.(bridge.Prelude); ok {
		handled, err := p.Prelude(bridge.PreludeContext{
			Direction: inv.Direction,
			Flags:     fs.Values,
			Out:       os.Stdout,
		})
		if err != nil {
			return err
		}
		if handled {
			return nil
		}
	}

	if err := fs.Validate(inv.Direction); err != nil {
		return err
	}

	return runConnector(conn, inv.Direction, fs.Values)
}

// runConnector connects to starfish, starts the connector, and blocks until an
// interrupt, then shuts down cleanly.
func runConnector(conn bridge.Connector, dir bridge.Direction, flags bridge.Flags) error {
	logger, err := newLogger(flags.String(bridge.FlagLogLevel), conn.Name())
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	connectCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	cfg := bridge.CommonConfigFrom(flags)
	cfg.Connector = conn.Name()
	cfg.Direction = dir
	br, err := bridge.Connect(connectCtx, cfg)
	if err != nil {
		return fmt.Errorf("connect to starfish: %w", err)
	}
	defer br.Close()

	rc := bridge.RunContext{Direction: dir, Flags: flags, Bridge: br, Logger: logger}
	if err := conn.Start(ctx, rc); err != nil {
		return fmt.Errorf("start %s connector: %w", conn.Name(), err)
	}
	logger.Info("bridging", "direction", dir)

	<-ctx.Done()
	logger.Info("shutting down")

	stopCtx, cancelStop := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancelStop()
	return conn.Stop(stopCtx)
}

// newLogger builds the stderr slog logger at the requested level, tagged with
// the connector name. It renders the custom "trace" level by name (slog would
// otherwise print it as "DEBUG-4").
func newLogger(level, connector string) (*slog.Logger, error) {
	lvl, err := bridge.ParseLogLevel(level)
	if err != nil {
		return nil, err
	}
	h := slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{
		Level: lvl,
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.LevelKey && a.Value.Any().(slog.Level) == bridge.LevelTrace {
				a.Value = slog.StringValue("TRACE")
			}
			return a
		},
	})
	return slog.New(h).With("connector", connector), nil
}
