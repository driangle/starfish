# Examples

Demo applications showcasing Starfish features across SDKs and adapters.

| Directory | Description |
|-----------|-------------|
| [typescript/](typescript/) | Node.js scripts demonstrating each TypeScript SDK feature |
| [python/](python/) | Python scripts demonstrating each Python SDK feature |
| [browser/](browser/) | Browser demos using the raw TypeScript SDK (WebGL video feedback over the media plane) |
| [p5js/](p5js/) | p5.js sketches using the Starfish p5 adapter |
| [threejs/](threejs/) | Three.js scenes using the Starfish Three.js adapter |

## Prerequisites

All examples require a running Starfish server at `ws://localhost:8080/starfish`. See [servers/](../servers/) for setup instructions.

## Projects

Every example declares a [**Project**](../protocol/spec/starfish-v0.1.md#35-projects) — the isolation scope a connection is bound to at handshake. The feature examples use the implicit Project `starfish-examples`, which needs no setup: an undeclared Project is permissive and zero-config.

The **pool-matchmaking** examples instead join a session by a declared **matchmaking policy**, so they use a *declared* Project (`starfish-matchmaking`) that must be provisioned ahead of time through the server's control-plane API. Start a server with a management key, then provision it once:

```bash
# Go / TypeScript server (control plane on the data-plane port :8080):
STARFISH_MGMT_KEY=<key> ./scripts/provision-example-project.sh

# Python server (control plane on a separate management port :8081):
STARFISH_MGMT_KEY=<key> ./scripts/provision-example-project.sh http://localhost:8081
```

This creates a Project with a default `auto` policy `duos` (group size 2) that the pool-matchmaking clients enter by name — no client-side pool creation. See each example's README for the exact commands.

## SDK Examples

The TypeScript and Python example sets each demonstrate the same five features:

- **Connection** -- session join/leave and connection state
- **Pub/Sub** -- topic subscription and publishing
- **Presence** -- setting and observing peer presence data
- **Shared State** -- collaborative state with replace, merge, and counter operations
- **Clock Sync** -- synchronized timing across clients

## Adapter Examples

The p5.js and Three.js examples demonstrate real-time collaboration in the browser -- multiplayer cursors, shared canvases, 3D avatar sync, collaborative scene editing, and more. Open multiple browser tabs to see collaboration in action.

See each subdirectory's README for setup and usage details.
