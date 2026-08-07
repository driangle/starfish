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

## Testing

- **End-to-end suites live in `integration/<connector>/`** — one test package per
  connector (`integration/midi/`, `integration/osc/`, …). Each drives the *real*
  connector (real payload encoding, real Publish/Subscribe over a websocket)
  against a running Starfish server, with a fake device or transport in place of
  hardware. They share the `integration/bridgetest` harness (server URL from
  `STARFISH_SERVER_URL`, unique session names, an SDK peer client, frame
  collectors), so a plain `go test ./...` with no server set skips them cleanly.
- **Run them via the Makefile**, which boots a server for you: `make test-bridge`
  runs every connector's suite; `make test-bridge-<connector>` (e.g.
  `make test-bridge-midi`) runs one. Both delegate to
  `scripts/run-bridge-integration-tests.sh <connector> [server-type]`, which
  builds and starts a server (`golang` by default) on a random port, exports
  `STARFISH_SERVER_URL`, runs `integration/<connector>/`, and tears everything
  down regardless of outcome.
- **The `integration/policy/` suite covers the `--policy` landing path** (as
  opposed to the fixed-`--session` path the connector suites use). It provisions
  a Project + matchmaking policy through the control-plane admin API, so the Go
  starter now boots with `-mgmt-key` and surfaces `STARFISH_MGMT_KEY` +
  `STARFISH_ADMIN_URL` to the tests (via `bridgetest.RequireAdmin` /
  `ProvisionPairProject`). The bridge enters the policy and a `bridgetest.PolicyPeer`
  enters the same pool, so the server matches them into one minted session; the
  suite then asserts a topic message flows. It skips cleanly when the admin
  env is unset (e.g. a non-Go server). Run it with `make test-bridge-policy`;
  `make test-bridge` includes it.
- **Connectors expose a `NewWith…` seam** so tests inject a fake in place of real
  hardware — MIDI's `NewWithDriver(newDriver)` and OSC's
  `NewOSCWithTransport(newTransport)`. The seam takes a factory for the connector's
  backend, letting the suite feed signals without a physical device or a bound UDP
  port. Every new connector should offer the equivalent seam.
