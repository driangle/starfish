# Starfish Go Server

Go WebSocket server implementation for the Starfish protocol.

## Running

```bash
go run . -addr :8080 -log-level info
```

`-log-level` (least→most verbose): `error`, `warn`, `info` (default), `debug`, `trace`.
`debug` logs one line per frame in/out (header only); `trace` logs the full frame JSON.
Leveled logging lives in `starfish/logger.go`; `debug`/`trace` are for local debugging, not production load.

## Verification

Before considering any changes complete, run the following checks from this directory (`servers/golang/`):

```bash
# Vet (static analysis, must pass with no errors)
go vet ./...

# Format check (should produce no output — if it does, formatting is needed)
gofmt -l .

# Unit tests
go test ./...
```

All commands must exit with code 0. Do not skip any of them.

If formatting check shows files, run `gofmt -w .` and include the formatting fixes in your changes.
