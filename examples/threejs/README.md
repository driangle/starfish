# Starfish Three.js Examples

Example scenes demonstrating real-time collaboration in Three.js using the Starfish adapter.

## Prerequisites

- A running Starfish server on `ws://localhost:8080`
- Node.js installed

## Setup

```bash
# From the repo root, build the SDK and adapter
cd sdks/typescript && npm install && npm run build && cd ../..
cd adapters/threejs && npm install && npm run build && cd ../..

# Install example dependencies
cd examples/threejs && npm install

# Serve the examples
npm run serve
```

Then open the example URLs in multiple browser tabs to see collaboration in action.

## Projects

Every scene declares a [Project](../../docs) at connect time. The feature scenes
use the implicit, zero-config `starfish-examples` Project and join a named
session directly — no provisioning required. The pool-matchmaking scene instead
joins a **declared** Project (`starfish-matchmaking`) by matchmaking **policy**,
so the server routes it into a session automatically.

### Provision the example Project

The pool-matchmaking scene needs the `starfish-matchmaking` Project to exist
before it can join by policy. Provision it once, out-of-band:

```bash
# Start the Starfish server with a management key, then from the repo root:
../../scripts/provision-example-project.sh
```

This creates the `starfish-matchmaking` Project with a default `auto` policy
named `duos` (groupSize 2) that clients enter by name.

## Examples

### 3D Avatar Sync (`avatars/`)

Each connected user controls a colored avatar with WASD keys and mouse drag. All other users' avatars appear in real-time, smoothly interpolating to their latest position.

**Controls:** WASD/arrows = move, mouse drag = rotate

**Adapter features demonstrated:**
- `starfishThree({ peers: { onJoin, onLeave } })` — peer lifecycle callbacks for scene graph management
- `sf.start()` / `sf.setPresence()` — connection and presence lifecycle
- `sf.eachPeer()` — iterating peers with their presence data for smooth interpolation
- `sf.peers` / `sf.connected` — reading the peer list and connection status

### Shared 3D Scene (`shared-scene/`)

All users place and manipulate 3D objects on a shared ground plane. Click to add random primitives, drag to move them, Delete to remove. Peer cursor positions appear as rings on the ground.

**Controls:** Click ground = place object, click + drag = move, Delete/Backspace = remove

**Adapter features demonstrated:**
- `sf.on(topic, cb)` / `sf.emit(topic, payload)` — subscribing and publishing object events
- `sf.stream(topic, payload)` — unreliable fast delivery for drag updates
- `sf.setShared(key, data)` / `sf.onShared(key, cb)` — persisting scene state for late joiners
- `sf.setPresence()` / `sf.eachPeer()` — showing peer cursor positions

### Pool Matchmaking (`pool-matchmaking/`)

The user opens the page and is automatically paired with exactly one other user. Once matched, both users see each other's cursor as a ring on a shared 3D ground plane. No manual session input required — the scene joins the `starfish-matchmaking` Project by its `duos` policy and the server matches it into a session and auto-joins it. Requires the example Project to be provisioned first (see [Provision the example Project](#provision-the-example-project)).

**Adapter features demonstrated:**
- `starfishThree({ project, policy })` — join-by-policy matchmaking (server-side, no client matchmaking)
- `sf.setPresence()` / `sf.eachPeer()` — showing peer cursor positions once a peer appears
- `sf.peers` / `sf.connected` — reading the peer list and connection status
- Two visual states: waiting, connected

### Collaborative Scene Editor (`scene-editor/`)

A pre-populated 3D scene where any peer can select objects and edit their properties (color, scale, rotation). Each object's state is stored as a separate shared state key, enabling fine-grained collaborative editing. Peer selections are highlighted with colored outlines.

**Controls:** Click = select, C = change color, +/- = scale, R = rotate 45°

**Adapter features demonstrated:**
- `sf.setShared("obj:<id>", props)` / `sf.onShared()` — per-object property sync via shared state keys
- `sf.getShared(key)` — reading cached shared state for late-joiner initialization
- `sf.setPresence({ selectedId })` — broadcasting selection state
- `sf.eachPeer()` — rendering colored outlines for peer selections

### Video Textures (`video-textures/`)

Every peer shares their webcam, and each remote stream renders as a `THREE.VideoTexture` on a spinning cube — a live 3D video wall over a full WebRTC mesh, with no server-side media. Cubes appear and dispose as peers come and go.

**Adapter features demonstrated:**
- `starfishThree({ media: { three: THREE } })` — enabling the WebRTC media plane (RFC 0001)
- `sf.media.share(stream)` — sharing the webcam; the adapter auto-links RTC to every peer
- `sf.media.onRemoteTexture()` / `onRemoteTextureEnded()` — mapping remote streams to `VideoTexture`s and disposing them on leave
- `sf.media.remoteTextures()` — reading the live remote stream list
