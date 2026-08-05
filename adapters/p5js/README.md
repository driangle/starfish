# Starfish p5.js Adapter

p5.js integration for [Starfish](https://github.com/driangle/starfish), built on the [TypeScript client](../../clients/typescript).

Adds realtime presence, topic messaging, shared state, and peer-to-peer communication to p5.js sketches.

## Installation

```bash
npm install @driangle/starfish-p5
```

Or include the global build via a `<script>` tag:

```html
<script src="https://unpkg.com/@driangle/starfish-p5/dist/starfish-p5.global.js"></script>
```

The global build exposes `starfishP5` and `StarfishP5` on `window`.

## Quick Start

```javascript
let sf;

function setup() {
  createCanvas(400, 400);

  sf = starfishP5({
    url: "ws://localhost:8080/starfish",
    session: "my-sketch",
    name: "Player-" + floor(random(1000)),
  });

  sf.start();
}

function draw() {
  background(220);

  // Broadcast your cursor position
  sf.setPresence({ x: mouseX, y: mouseY });

  // Draw each peer's cursor
  sf.eachPeer((peer) => {
    ellipse(peer.presence.x, peer.presence.y, 20, 20);
  });
}
```

## Options

```typescript
starfishP5({
  url: string;                // WebSocket server URL
  project?: string;           // Project to connect to (default: implicit "default")
  session?: string;           // Join this named session directly
  policy?: string;            // OR be matched into a session via this declared policy
  attributes?: Record<string, unknown>;  // Matchmaking attributes for policy join
  p5?: P5Instance;            // p5 instance — enables automatic cleanup on sketch removal
  name?: string;              // Display name (included in presence data)
  meta?: Record<string, unknown>;  // Custom metadata (included in presence data)
  presence?: {
    throttleMs?: number;      // Min interval between presence updates (default: 50ms)
  };
  auth?: { type: string; token?: string };  // Authentication
  reconnect?: ReconnectOptions;             // Reconnection settings
  media?: boolean | MediaOptions;           // Enable WebRTC media sharing (see below)
});
```

Provide **either** a `session` (join a named session directly) **or** a
`project` (be matched into a session by a policy — see
[Projects & Matchmaking](#projects--matchmaking)). Omitting both throws.

## API

### Lifecycle

| Method                   | Description                                         |
| ------------------------ | --------------------------------------------------- |
| `start(): Promise<void>` | Connect to server and join the session (idempotent) |
| `stop(): Promise<void>`  | Disconnect and clean up subscriptions               |

Only `on()` and `onShared()` may be called before `start()` — they buffer and
attach on connect. Every other verb (`emit`, `setShared`, `setPresence`,
`sendTo`, `broadcast`, `joinPool`, …) needs a connected client, so call them
after `await sf.start()`.

### Properties

| Property    | Type             | Description                                  |
| ----------- | ---------------- | -------------------------------------------- |
| `connected` | `boolean`        | Whether the client is connected              |
| `clientId`  | `string \| null` | This client's unique ID (assigned by server) |
| `peers`     | `PeerPresence[]` | Connected peers (excluding self)             |
| `client`    | `StarfishClient` | Underlying client instance for advanced use  |

### Presence

```javascript
// Broadcast your state (throttled — calls within throttleMs are dropped)
sf.setPresence({ x: mouseX, y: mouseY, color: "#ff0" });

// Iterate over peers
sf.eachPeer((peer) => {
  // peer.id       — unique ID
  // peer.name     — display name (from options.name)
  // peer.presence — latest presence data
  console.log(peer.name, peer.presence.x, peer.presence.y);
});
```

### Topics (Pub/Sub)

```javascript
// Subscribe — can be called before start(), subscriptions are buffered.
// Returns an unsubscribe that detaches just this callback. Subscribing the same
// topic twice is de-duped, so it never double-delivers.
const off = sf.on("stroke", (payload, from) => {
  line(payload.x1, payload.y1, payload.x2, payload.y2);
});
// off(); // later, to stop listening

// Publish
sf.emit("stroke", { x1: pmouseX, y1: pmouseY, x2: mouseX, y2: mouseY });
```

### Shared State

Session-scoped key-value storage visible to all peers.

```javascript
// Write
await sf.setShared("bg", { r: 240, g: 240, b: 240 });

// Read (from local cache)
const bg = sf.getShared("bg");

// Watch for changes — returns an unsubscribe that detaches just this watcher
const off = sf.onShared("bg", (data) => {
  background(data.r, data.g, data.b);
});
// off(); // later, to stop watching
```

### Direct Messaging

```javascript
// Send to a specific peer
sf.sendTo(peerId, { type: "invite" });

// Broadcast to all peers
sf.broadcast({ type: "ping" });
```

### Realtime Media (WebRTC)

Share your camera or canvas and draw remote peers' video — a full peer-to-peer
mesh (see [RFC 0001](../../protocol/rfcs/0001-realtime-media.md)). Enable it with
`media: true`; the adapter opens an RTC link to each peer automatically, so you
share once and reach everyone.

`sf.media` returns the media plane, or `null` when `media` wasn't enabled (it
never throws, so `sf.media?.…` and destructuring are safe). Use `sf.hasMedia` to
check availability. The examples below assume `media: true`.

```javascript
let sf;

function setup() {
  createCanvas(640, 480);
  sf = starfishP5({
    url: "ws://localhost:8080/starfish",
    session: "video-room",
    media: true, // turns on the WebRTC media plane
  });

  // Connect, then share the webcam with the whole session.
  sf.start().then(() => sf.media.shareCamera());
}

function draw() {
  background(18);
  // Draw every remote peer's video onto the canvas.
  sf.media.remoteVideos().forEach((rv, i) => {
    image(rv.element, i * 220, 0, 200, 150);
  });
}
```

**Sharing**

```javascript
sf.media.shareCamera(); // getUserMedia + share (audio + video)
sf.media.shareCanvas({ fps: 30 }); // share the sketch canvas via captureStream
sf.media.share(stream, { topic: "stage" }); // share any MediaStream, scoped

// Scope options mirror the SDK: session (default), a subset via `{ to: [...] }`,
// or a media topic via `{ topic: "stage" }` (call sf.media.subscribeTopic first).
```

**Receiving**

```javascript
sf.media.remoteVideos(); // RemoteVideo[] — one per inbound stream
sf.media.remoteVideo(peerId); // that peer's video, or undefined
sf.media.eachRemoteVideo((rv) => image(rv.element, x, y));
sf.media.onRemoteVideo((rv) => console.log("joined:", rv.peerId));
sf.media.onRemoteVideoEnded((rv) => console.log("left:", rv.peerId));
```

Each `RemoteVideo` is `{ peerId, topic, stream, element, video }`, where
`element` is a `p5.MediaElement` you can pass straight to `image()`. Videos are
removed automatically when a stream stops or a peer leaves.

## Projects & Matchmaking

A **Project** is the isolation scope your sketch connects to. Leave `project`
unset (or use `"default"`) for zero-config local dev — an _implicit_ Project that
behaves permissively, exactly as before. A Project provisioned server-side
through the control-plane API is _declared_: it owns **matchmaking policies** and
may be locked down so clients can only use those policies.

### Join a Project via a policy

Instead of naming a session, declare a `project` and a `policy`. The server
matches your sketch into a session per the policy and the adapter auto-joins it —
**no client-side matchmaking**:

```javascript
sf = starfishP5({
  url: "ws://localhost:8080/starfish",
  project: "studio-42",
  policy: "duos", // a declared matchmaking policy; omit to use the Project's default
  attributes: { language: "en" }, // optional matchmaking hints
});

sf.start(); // connects → matched → lands in a session
```

### Pools (advanced)

For sketches that drive session membership themselves, enter a pool and handle
the match manually. Two forms:

```javascript
// Policy-based — reference a declared policy by name (works in declared/lockdown
// Projects). The policy owns mode/groupSize/filter server-side. Options are
// optional and come last.
await sf.joinPolicy(
  "duos",
  (match) => {
    console.log("matched into", match.session, "with", match.peers);
    sf.client.join(match.session); // you decide when to join
  },
  { attributes: { skill: 5 } },
);

// Legacy ad-hoc — name the pool and supply config. Only works in implicit /
// non-lockdown Projects; a locked-down Project rejects it with `project.lockdown`.
await sf.joinPool(
  "lobby",
  (match) => {
    console.log("matched:", match.session);
  },
  { groupSize: 2, mode: "auto" },
);

// Leave either kind by its name (the policy name doubles as the pool name).
await sf.leavePool("duos");
```

## Errors

Server errors surface as `StarfishError`, re-exported for convenience. Branch on
`err.code` to react to Project/policy conditions:

```javascript
import { StarfishError } from "@driangle/starfish-p5";

try {
  await sf.start();
} catch (err) {
  if (err instanceof StarfishError) {
    switch (err.code) {
      case "project.forbidden": // Project not granted to this client
      case "project.not_found": // referenced Project does not exist
      case "project.lockdown": // ad-hoc create attempted in a locked-down Project
      case "pool.policy_not_found": // named policy is not declared
      case "pool.policy_required": // no policy named and the Project has no default
        console.error(err.code, err.message);
    }
  }
}
```

## Examples

See the [`examples/`](./examples) directory:

- **[Shared Cursors](./examples/cursors)** — each peer sees the others' mouse position in real time
- **[Shared Canvas](./examples/shared-canvas)** — collaborative drawing with topic pub/sub and shared background color
- **[Video Mesh](./examples/video-mesh)** — every peer shares their webcam and renders the others' video (WebRTC)

To run an example, start a [Starfish server](../../servers) and open the example's `index.html` in multiple browser tabs.

## License

MIT
