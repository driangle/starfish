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
// Write (whole-value replace — see note below)
await sf.setShared("bg", { r: 240, g: 240, b: 240 });

// Read (from local cache)
const bg = sf.getShared("bg");

// Watch for changes — returns an unsubscribe that detaches just this watcher
const off = sf.onShared("bg", (data) => {
  background(data.r, data.g, data.b);
});
// off(); // later, to stop watching
```

`setShared(key, value)` always **replaces** the whole value at `key` (it writes
with `op: "replace"`). There is no partial-update, merge, or increment op on the
adapter — to change one field of an object you read the current value, edit your
copy, and write the whole object back. Concurrent writers therefore last-write-win
the entire key, not per-field.

### Direct Messaging

```javascript
// Send to a specific peer
sf.sendTo(peerId, { type: "invite" });

// Broadcast to all peers
sf.broadcast({ type: "ping" });
```

### Adapter verbs vs. the SDK

The adapter renames the SDK's methods to shorter, creative-coding-friendly verbs.
`sf.client` is public, so if you drop down to the raw
[TypeScript client](../../sdks/typescript) this is the mapping:

| Adapter                      | SDK (`sf.client`)                                                   |
| ---------------------------- | ------------------------------------------------------------------- |
| `sf.on(topic, cb)`           | `client.topics.subscribe(topic)` + `client.topics.topic$(topic)`    |
| `sf.emit(topic, payload)`    | `client.topics.publish(topic, payload)`                             |
| `sf.setShared(key, value)`   | `client.state.set({ key, scope: "session", op: "replace", value })` |
| `sf.getShared(key)`          | cached from `client.state` (updated on change)                      |
| `sf.onShared(key, cb)`       | `client.state` change subscription for `key`                        |
| `sf.setPresence(data)`       | `client.presence.set(data)`                                         |
| `sf.sendTo(peerId, payload)` | `client.messaging.send(peerId, payload)`                            |
| `sf.broadcast(payload)`      | `client.messaging.broadcast(payload)`                               |

**Watch the two `on`s.** `sf.on(topic, cb)` is a **topic-scoped** subscription —
`cb` fires only for messages published to that topic. The raw client's
`sf.client.onFrame(cb)` is different: it fires for **every** inbound frame on the
connection (presence, state, topics, everything), on every update. Reach for
`sf.on` for pub/sub; only use `client.onFrame` when you genuinely want the raw
firehose.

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

Each `RemoteVideo` is `{ peerId, topic, stream, element, video }`. Videos are
removed automatically when a stream stops or a peer leaves.

**`element` vs `video` — which to reach for:**

| Field     | Type                                                  | Use it when                                                                                                                                                          |
| --------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `element` | `p5.MediaElement` (raw `<video>` if p5 isn't present) | Drawing into the sketch — pass it straight to p5's `image(rv.element, x, y, w, h)`, or call p5 media helpers on it. This is the one you want in almost every sketch. |
| `video`   | `HTMLVideoElement` (raw DOM node)                     | Doing DOM-level work p5 doesn't cover — reading `videoWidth`/`videoHeight`, styling/positioning the node, attaching listeners, or mounting it outside the canvas.    |

When p5 is available, `element` wraps the same underlying `<video>` that `video`
exposes directly (`element.elt === video`), so they're two handles onto one
stream — pick `element` to draw, `video` for raw DOM access.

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

Most sketches never touch pools — a `session` or a `policy` on `start()` (above)
is enough. Pools are for sketches that want to **drive session membership
themselves**: you enter a named pool, the server matches you with other peers,
your `onMatch` callback fires with the match, and _you_ decide when to join the
session. Two entry forms:

```javascript
let sf;

function setup() {
  sf = starfishP5({ url: "ws://localhost:8080/starfish", project: "arcade" });

  sf.start().then(() => {
    // Policy-based — reference a declared policy by name (works in declared /
    // locked-down Projects). The policy owns mode/groupSize/filter server-side,
    // so you only pass matchmaking `attributes`. Options are optional and last.
    sf.joinPolicy(
      "duos",
      (match) => {
        console.log("matched into", match.session, "with", match.peers);
        sf.client.join(match.session); // you decide when to join
      },
      { attributes: { skill: 5 } },
    );
  });
}
```

```javascript
// Legacy ad-hoc — name the pool and supply its config yourself. Only works in
// implicit / non-lockdown Projects; a locked-down Project rejects ad-hoc config
// with `project.lockdown` (prefer joinPolicy for declared Projects).
sf.joinPool(
  "lobby",
  (match) => {
    console.log("matched:", match.session, match.peers);
    sf.client.join(match.session);
  },
  { groupSize: 2, mode: "auto", filter: { language: "@self" } },
);

// Leave either kind by name — synchronous. The policy name doubles as the pool
// name, so leavePool tears down whichever you entered.
sf.leavePool("duos");
```

Both `joinPool`/`joinPolicy` are async (they `await` the server's pool-enter).
`leavePool` is synchronous. Each pool is entered at most once — a duplicate
`joinPool`/`joinPolicy` for the same name is a no-op, and after `leavePool` the
`onMatch` callback stops firing.

`onMatch` receives `{ pool, peers, session }`: the pool/policy name, the matched
peer ids, and the session id to join.

**`PoolOptions`** (the third argument to `joinPool`; `joinPolicy` takes only
`{ attributes? }`, since the policy owns the rest server-side):

| Field        | Type                      | Default  | Description                                                                                           |
| ------------ | ------------------------- | -------- | ----------------------------------------------------------------------------------------------------- |
| `groupSize`  | `number`                  | `2`      | How many peers form a match.                                                                          |
| `mode`       | see table below           | `"auto"` | Matchmaking strategy. Set only when creating the pool; ignored if the pool already exists.            |
| `attributes` | `Record<string, unknown>` | —        | This peer's own metadata, advertised to matchmaking. Other peers' `filter`s are evaluated against it. |
| `filter`     | `Record<string, string>`  | —        | Constrains _who_ you match with (**auto mode only**) — see below.                                     |

**`mode`** — one of:

| Mode          | Who matches  | Description                                                                                                       |
| ------------- | ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `"auto"`      | Server       | Server pairs peers automatically in FIFO order. Peers don't see each other. Scales to any pool size. **Default.** |
| `"claim"`     | Any member   | Members see the full member list; first claim wins.                                                               |
| `"mutual"`    | Both members | A match requires both peers to claim each other.                                                                  |
| `"propose"`   | Both members | One peer proposes, the other accepts or rejects.                                                                  |
| `"delegated"` | Matchmaker   | A privileged matchmaker-role client assigns the groups.                                                           |

`claim`/`mutual`/`propose` expose the member list for client-side matching logic
(small/medium pools); `auto` and `delegated` keep members invisible and scale
freely. See [protocol §7](../../protocol/spec/starfish-v0.1.md#7-pool-matchmaking)
for the full semantics.

**`filter`** (auto mode only) narrows who you'll match with. Each entry is an
attribute key on the _other_ peer that must equal the given value — a literal
(`{ language: "en" }`), or `"@self"` to require the other peer share _your_ value
for that key (`{ language: "@self" }` → "only match peers with the same language
as me"). Multiple entries are AND-ed, and both peers' filters must hold for a
match. `filter` is distinct from `attributes`: `attributes` describes _you_,
`filter` constrains _them_.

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
