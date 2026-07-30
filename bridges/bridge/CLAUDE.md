# starfish-bridge

CLI that proxies external signal protocols (MIDI, OSC, …) in/out of starfish
topics. Core lives in `bridge/`; protocol connectors in `connectors/`.

## Conventions

- **Logging is leveled (`log/slog`).** `RunContext.Logger` is a `*slog.Logger`
  whose level comes from the shared `--log-level` flag (trace|debug|info|warn|error).
- **New connectors must log every event at `debug`** — one line per message
  received/sent, with the decoded payload. Log raw bytes and unmodeled/skipped
  messages at `bridge.LevelTrace`. Reserve `info` for lifecycle, `error` for
  failures. See `connectors/midi.go` for the pattern.
- **Common flags belong in the core** (`bridge/flags.go`), not individual
  connectors, so every protocol gets them uniformly.
