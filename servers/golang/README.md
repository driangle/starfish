# Starfish Go Server

Go server implementation for the Starfish protocol.

## Installation

```bash
go install github.com/driangle/starfish/servers/golang@latest
```

Or to use the `starfish` package as a library in your own project:

```bash
go get github.com/driangle/starfish/servers/golang
```

## Usage as a Library

```go
package main

import (
	"log"
	"net/http"

	"github.com/driangle/starfish/servers/golang/starfish"
)

func main() {
	config := starfish.DefaultConfig()
	config.Addr = ":8080"

	hub := starfish.NewHub(config)
	hub.StartHeartbeatChecker()

	http.Handle("/starfish", hub)
	log.Fatal(http.ListenAndServe(config.Addr, nil))
}
```

### Authentication

Authentication is optional and off by default (`DefaultConfig` uses
`AllowAllAuthenticator`: no credentials, declared project honored). Supply a
`Config.Authenticator` to require credentials during the handshake — clients
presenting none are rejected with `auth.required`, invalid credentials with
`auth.failed`, and the welcome advertises `auth: { required: true }` (§3.4).

A built-in constant-time bearer-token authenticator is provided:

```go
config := starfish.DefaultConfig()
config.Authenticator = starfish.NewTokenAuthenticator("s3cret")
```

Implement the `Authenticator` interface for custom schemes; it also resolves the
effective project from the credential (§3.4.6).

## Running the Binary

### Prerequisites

- Go 1.26+

```bash
cd servers/golang

# Build and run
go build -o starfish-server .
./starfish-server
```

The server listens on `ws://localhost:8080/starfish` by default.

### Options

| Flag | Default | Description |
|------|---------|-------------|
| `-addr` | `:8080` | Address to listen on |
| `-log-level` | `info` | Log verbosity: `trace` \| `debug` \| `info` \| `warn` \| `error` |
| `-mgmt-key` | _(unset)_ | Management key that enables the control-plane API (§26). Falls back to `STARFISH_MGMT_KEY`. When unset, only the data plane is exposed. |

```bash
# Run on a custom port
./starfish-server -addr ":9000"

# Enable the control plane (Project provisioning API at /admin/projects)
STARFISH_MGMT_KEY=topsecret ./starfish-server
```

### Control plane (Project provisioning)

When a management key is set, the server also serves the out-of-band
`/admin/projects` REST API (protocol spec §26) for provisioning Projects ahead
of time — declaring matchmaking policies, credential bindings, and lockdown.
Requests are guarded by `Authorization: Bearer <mgmt-key>`. Projects that are
never provisioned behave as implicit (permissive) scopes, exactly as before.

```bash
curl -X POST http://localhost:8080/admin/projects \
  -H "Authorization: Bearer topsecret" \
  -H "Content-Type: application/json" \
  -d '{"id":"studio-42","policies":[{"name":"duos","mode":"auto","groupSize":2,"default":true}]}'
```

### Run without building

```bash
go run .
```

## License

MIT — see [LICENSE](LICENSE) for details.
