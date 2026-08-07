# Starfish Go SDK

Go client library for the [Starfish](../../protocol/spec/starfish-v0.1.md) real-time
communication protocol — sessions, pub/sub topics, direct messaging, presence,
shared state, and an optional WebRTC data/media plane over a single WebSocket
control plane.

## Installation

```bash
go get github.com/driangle/starfish/sdks/golang
```

```go
import "github.com/driangle/starfish/sdks/golang/starfish"
```

Requires Go 1.26+.

## Quick start

```go
package main

import (
	"context"
	"log"

	"github.com/driangle/starfish/sdks/golang/starfish"
)

func main() {
	ctx := context.Background()

	client := starfish.NewClient(starfish.ClientOptions{
		Server: "ws://localhost:8080/starfish",
		Client: &starfish.ClientIdentity{Name: "projector-left", Role: "visuals"},
	})

	if err := client.Connect(ctx); err != nil {
		log.Fatal(err)
	}
	defer client.Disconnect()

	if _, err := client.Join(ctx, "show-abc", &starfish.JoinOptions{Create: true}); err != nil {
		log.Fatal(err)
	}

	// Receive on a topic...
	client.Subscribe(ctx, "lights")
	client.On(starfish.EventFilter{Topic: "lights"}, func(f *starfish.Frame) {
		log.Printf("lights: %v", f.Payload)
	})

	// ...and publish to it.
	client.Publish(ctx, "lights", map[string]any{"cue": "blackout"}, nil)
}
```

Every network call takes a `context.Context` for cancellation and timeouts.

## Connecting

```go
client := starfish.NewClient(starfish.ClientOptions{
	Server:    "ws://localhost:8080/starfish",
	Project:   "studio-42",                        // isolation scope (see below)
	Client:    &starfish.ClientIdentity{Name: "cam", Role: "sensor"},
	Auth:      &starfish.AuthOptions{Type: "token", Token: "…"}, // optional
	Reconnect: &starfish.ReconnectOptions{Enabled: true},        // optional
	RTC:       &starfish.RTCOptions{},                           // optional WebRTC
})

err := client.Connect(ctx)
```

Authentication is optional. When a server requires it, `Connect` returns a
`*starfish.Error` carrying `auth.required` (no credentials presented) or
`auth.failed` (credentials rejected); match it with `errors.As`. The `Auth`
envelope is extensible — use `Token` for the conventional `token` scheme, or
`Fields` to carry credential fields for a custom scheme (e.g.
`AuthOptions{Type: "shared-secret", Fields: map[string]any{"secret": "…"}}`).

Observe connection state (`Disconnected`, `Connecting`, `Connected`,
`Reconnecting`):

```go
client.OnConnectionChange(func(s starfish.ConnectionState) {
	log.Printf("connection: %s", s)
})
```

Reconnection is automatic when `Reconnect.Enabled` is set; the client restores
its session, pool, topic, and presence memberships via a resume token.

## Projects and session instances

A **Project** is the isolation scope for your sessions and pools (§3.5) — the
same session name in two Projects is two different rooms. Set it once at
construction; the effective Project assigned by the server is on
`client.Project()`.

A Project provisioned ahead of time through the control-plane API is *declared*
(it owns matchmaking policies and may be locked down); one that is merely
referenced by a client is *implicit* and behaves permissively. The reserved
`"default"` Project is always implicit. Provisioning declared Projects is a
server/dashboard concern — see [Control plane](#control-plane) below.

An **instance** lets a stable session name be reused for distinct rooms over time
(e.g. one per event), without renaming.

```go
client := starfish.NewClient(starfish.ClientOptions{
	Server:  "ws://localhost:8080/starfish",
	Project: "studio-42",
})
_ = client.Connect(ctx)
log.Println(client.Project()) // "studio-42"

// A fresh instantiation of the same room name:
client.Join(ctx, "main-stage", &starfish.JoinOptions{
	Create:   true,
	Instance: "2026-07-27-evening",
})
```

Both default when omitted (`"default"` Project, `"default"` instance), so
single-tenant apps need not set either.

## Control plane

Projects (and their matchmaking policies, credential bindings, and lockdown
flag) are **provisioned out-of-band** through the control-plane HTTP API, not
over this client's WebSocket. That provisioning/admin API is intentionally
**not** part of this SDK — clients only *reference* a Project by id at connect
and read back the effective one from the welcome. Declaring Projects and
policies is a server/dashboard responsibility.

## Sessions

```go
result, err := client.Join(ctx, "show-abc", &starfish.JoinOptions{
	Create: true,
	Name:   "dancer-1",
	Role:   "performer",
	Meta:   map[string]any{"color": "red"},
})
// result.Clients is the current roster.

client.Clients() // everyone in the session
client.Peers()   // everyone except you

client.Leave(ctx)
```

## Pool matchmaking & Join

A **pool** matches clients into a session (§7.3). Matchmaking precedes session
membership, so pool operations do not require an active session — on a match the
server mints a session name that the matched peers join. Access the matchmaking
client via `client.Pool()`.

### Enter a pool

Two forms. The **ad-hoc** form names the pool and supplies its config (works in
implicit and non-lockdown Projects):

```go
pool := client.Pool()

pool.OnMatched(func(e starfish.PoolMatchedEvent) {
	// The session is minted lazily; join it create-or-join.
	client.Join(ctx, e.Session, &starfish.JoinOptions{Create: true})
})

pool.Enter(ctx, "lobby", &starfish.PoolEnterOptions{
	GroupSize: 2,
	Mode:      starfish.PoolModeAuto, // auto | claim | mutual | propose | delegated
	Create:    true,
})
```

The **policy-based** form references a declared matchmaking policy by name (or
omits it for the Project's default policy); the policy owns
`mode`/`groupSize`/`filter`:

```go
pool.EnterPolicy(ctx, &starfish.PoolPolicyEnterOptions{
	Policy:     "duos",                          // empty uses the Project's default policy
	Attributes: map[string]any{"language": "en"},
})
```

### One-call Join

`JoinProject` collapses connect + match + join into one call — the "join a
Project, not a Session" ergonomic (§7.12). It connects (declaring the Project),
enters the named-or-default policy, waits for the match, and joins the minted
session. It awaits a match, so it is meant for `auto` policies:

```go
result, err := client.JoinProject(ctx, "studio-42", &starfish.JoinProjectOptions{
	Policy: "duos", // empty uses the Project's default policy
})
// result.Clients is the roster of the matched session.
```

### Interactive modes

For `claim`/`mutual`/`propose`/`delegated` pools, use `EnterPolicy` (or `Enter`)
plus the explicit flow. The roster is available via `pool.Members()` and
`pool.OnMembersChange`:

```go
pool.Claim(ctx, "lobby", "peer-id")   // claim / mutual
pool.Accept(ctx, "lobby", "peer-id")  // propose
pool.Reject(ctx, "lobby", "peer-id")  // propose
pool.Assign(ctx, "lobby", [][]string{{"a", "b"}}) // delegated (matchmaker groups members)

pool.OnProposal(func(e starfish.PoolProposalEvent) { /* someone proposed */ })
pool.OnClaimRejected(func(e starfish.PoolClaimRejectedEvent) { /* your claim was rejected */ })
pool.Leave(ctx, "lobby")
```

## Topics (pub/sub)

```go
client.Subscribe(ctx, "pose")
client.Publish(ctx, "pose", map[string]any{"x": 0.4, "y": 0.8}, nil)
client.Unsubscribe(ctx, "pose")
```

## Direct messaging & broadcast

```go
client.Send(ctx, "client_b912", map[string]any{"gesture": "freeze"}, nil)
client.SendMulti(ctx, []string{"a", "b"}, map[string]any{"cue": "go"}, nil)
client.Broadcast(ctx, map[string]any{"cue": "start"}, nil)

client.OnMessage(func(f *starfish.Frame) {
	log.Printf("from %s: %v", f.Header.From, f.Payload)
})
```

## Presence

Ephemeral, full-replace per-client state scoped to the session:

```go
client.SetPresence(ctx, map[string]any{"x": 0.4, "y": 0.8})

client.OnPresence(func(f *starfish.Frame) { /* someone updated */ })
client.Presence("client_b912") // one peer's presence
client.PresenceAll()           // everyone's
```

## Shared state

Server-authoritative key/value state with optimistic concurrency:

```go
res, err := client.Set(ctx, &starfish.SetOptions{
	Key:   "score",
	Scope: starfish.ScopeSession, // or ScopeSelf
	Op:    starfish.OpReplace,    // OpMerge, OpCounterAdd, OpSetAdd, …
	Value: 12,
})
// res.Version is the new monotonic version.

got, err := client.Get(ctx, &starfish.GetOptions{Key: "score", Scope: starfish.ScopeSession})

client.OnStateChanged(func(f *starfish.Frame) { /* a value changed */ })
```

## Events

`On` subscribes to any frame matching a filter; the returned `Unsubscribe`
removes the handler.

```go
unsub := client.On(starfish.EventFilter{Resource: "session", Method: "connected"},
	func(f *starfish.Frame) { log.Printf("joined: %v", f.Payload) })
defer unsub()
```

## Clock sync

```go
client.ClockSync(ctx)       // filtered minimum-RTT samples; starts periodic re-sync
now := client.ClockNow()    // drift-corrected estimated server time (ms)
off := client.ClockOffset()
uncertainty := client.ClockError() // approximately half the minimum RTT (ms)

// Receivers with a synchronized clock hold these cues until execAt.
execAt := client.ClockNow() + 500
client.Publish(ctx, "lights", map[string]any{"cue": "blackout"},
	&starfish.PublishOptions{ExecAt: &execAt})
client.Send(ctx, "client_b912", map[string]any{"gesture": "freeze"},
	&starfish.SendOptions{ExecAt: &execAt})
client.Broadcast(ctx, map[string]any{"cue": "start"},
	&starfish.SendOptions{ExecAt: &execAt})
```

## WebRTC (optional)

Set `RTC` in `ClientOptions` to enable peer-to-peer data channels; low-latency
messages and topic fanout then travel directly between peers with WebSocket
fallback. See `ConnectRTC`, `RTCSend`, `RTCPeers`, and the media-plane API on
`Client.Media`.

## Error handling

Protocol errors are returned as `*starfish.Error` with a machine-readable `Code`
(e.g. `session.not_found`, `project.forbidden`, `session.ambiguous_instance`,
`state.conflict`). The Project control-plane conditions are exported as sentinel
errors you match with `errors.Is` — `starfish.ErrProjectForbidden`,
`ErrProjectNotFound`, `ErrProjectLockdown`, `ErrPoolPolicyNotFound`,
`ErrPoolPolicyRequired` — and the corresponding `Code*` constants
(`starfish.CodeProjectForbidden`, …) name the raw wire codes:

```go
if _, err := client.Join(ctx, "show-abc", nil); err != nil {
	switch {
	case errors.Is(err, starfish.ErrProjectForbidden):
		// the server's authenticator denied this Project
	default:
		// inspect the structured error for any other code
		var sfErr *starfish.Error
		if errors.As(err, &sfErr) && sfErr.Code == "session.not_found" {
			// pass Create: true to create it
		}
	}
}
```

## API reference

Full API documentation is available via `go doc`:

```bash
go doc github.com/driangle/starfish/sdks/golang/starfish
go doc github.com/driangle/starfish/sdks/golang/starfish.Client
```

### Browsable HTML reference

A self-contained, static HTML rendering of the godoc (the same content served
on the docs site under `/starfish/api/go/`) is generated with
[gopages](https://github.com/johnstarich/go/gopages):

```bash
make docs-api
```

This writes the site to `build/api-docs/` — open `build/api-docs/index.html` in
a browser to read it (no server required). The exact invocation is:

```bash
go run github.com/johnstarich/go/gopages@v0.1.29 -out build/api-docs -base /starfish/api/go
```

Pinning the tool version with `go run <tool>@<version>` keeps the build
reproducible and leaves this module's `go.mod`/`go.sum` untouched. The
`build/` directory is gitignored; only source and config are committed.

## License

MIT
