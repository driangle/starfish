# Starfish Three.js Adapter

Three.js integration for [Starfish](https://github.com/driangle/starfish), built on the TypeScript SDK.

Adds realtime presence, peer lifecycle callbacks, topic messaging, shared state, and peer-to-peer communication to Three.js scenes.

## Installation

```bash
npm install @driangle/starfish-three
```

## Quick Start

```typescript
import { starfishThree } from "@driangle/starfish-three";

const sf = starfishThree({
  url: "ws://localhost:8080",
  session: "my-scene",
  peers: {
    onJoin: (peer) => console.log("joined:", peer.id),
    onUpdate: (peer) => updateAvatar(peer.id, peer.presence),
    onLeave: (peer) => removeAvatar(peer.id),
  },
});

await sf.start();

// In your render loop
sf.setPresence({ pos: [camera.position.x, camera.position.y, camera.position.z] });
```

Provide **either** a `session` (join a named session directly) **or** a
`project` (be matched into a session by a policy — see
[Projects & Matchmaking](#projects--matchmaking)). Omitting both throws.

## API

- **`starfishThree(options)`** / **`new StarfishThree(options)`** — create an adapter instance
- **`start()` / `stop()`** — connect/disconnect (`start()` is idempotent)
- **`setPresence(data)`** — broadcast your state (throttled)
- **`peers`** / **`eachPeer(fn)`** — read other clients' presence
- **`on(topic, cb)` / `emit(topic, payload)`** — pub/sub messaging (`on` returns an unsubscribe function)
- **`stream(topic, payload)`** — unreliable RTC delivery (ideal for high-frequency pose data)
- **`setShared(key, data)` / `getShared(key)` / `onShared(key, cb)`** — shared session data (whole-value replace, not merge; `onShared` returns an unsubscribe function)
- **`joinPolicy(policy, onMatch, options?)` / `joinPool(pool, onMatch, options?)` / `leavePool(pool)`** — matchmaking (see [below](#projects--matchmaking))
- **`sendTo(peerId, payload)` / `broadcast(payload)`** — direct and broadcast messaging
- **`connected`** — connection status; poll it in your render loop
- **`media` / `hasMedia`** — the realtime media plane, or `null` when media is disabled

### Lifecycle

Only the subscription verbs — `on(topic, cb)` and `onShared(key, cb)` — may be called
before `start()`; they are buffered and attached once the client connects. Every other
verb (`emit`, `stream`, `setPresence`, `setShared`, `sendTo`, `broadcast`, `joinPool`,
`joinPolicy`) expects a started client, so call them after `await sf.start()`.

### Connection state

`connected` is a boolean you **poll from the render loop** — the idiomatic pattern for a
Three.js app that already runs every frame:

```typescript
function animate() {
  requestAnimationFrame(animate);
  statusDot.style.background = sf.connected ? "#39d353" : "#f85149";
  renderer.render(scene, camera);
}
```

For event-driven state (e.g. distinguishing `connecting` / `reconnecting` / `disconnected`
or reacting to a dropped connection), subscribe to the underlying client's observable via
the public `client`: `sf.client.connectionState$.subscribe((state) => …)`.

## Realtime Media (WebRTC)

Share your camera or canvas and render remote peers' video as `THREE.VideoTexture`s
— a full peer-to-peer mesh (see [RFC 0001](../../protocol/rfcs/0001-realtime-media.md)).
Enable it with `media`; the adapter opens an RTC link to each peer automatically,
so you share once and reach everyone. Pass the `THREE` namespace so the adapter can
build textures without depending on `three` itself:

```typescript
import * as THREE from "three";

const sf = starfishThree({
  url: "ws://localhost:8080/starfish",
  session: "video-room",
  media: { three: THREE }, // turns on the WebRTC media plane
});

await sf.start();

// `sf.media` is null unless media was enabled, so grab it once:
const media = sf.media;
if (!media) throw new Error("media not enabled");

await media.shareCamera(); // getUserMedia + share to the whole session

// Put a peer's live video on any material:
media.onRemoteTexture((rt) => (cube.material.map = rt.texture));
```

**Sharing**

```typescript
// `media` is the non-null handle from `const media = sf.media` above.
media.shareCamera(); // getUserMedia + share (audio + video)
media.shareCanvas({ fps: 30 }); // share the WebGL canvas via captureStream
media.share(stream, { topic: "stage" }); // share any MediaStream, scoped

// Scope options mirror the SDK: session (default), a subset via `{ to: [...] }`,
// or a media topic via `{ topic: "stage" }` (call media.subscribeTopic first).
```

**Receiving**

```typescript
media.remoteTextures(); // RemoteTexture[] — one per inbound stream
media.remoteTexture(peerId); // that peer's texture, or undefined
media.applyToMaterial(peerId, material); // set material.map to their video
media.onRemoteTexture((rt) => console.log("joined:", rt.peerId));
media.onRemoteTextureEnded((rt) => console.log("left:", rt.peerId));
```

Each `RemoteTexture` is `{ peerId, topic, stream, texture, video }`. Reach for **`texture`**
in almost every case — it's the `THREE.VideoTexture` you assign to a material's `map`. The
raw **`video`** (`HTMLVideoElement`) is there only if you need direct playback or DOM control
(pause, volume, a plain `<video>` overlay). Textures are disposed automatically when a stream
stops or a peer leaves.

## Projects & Matchmaking

A **Project** is the isolation scope your app connects to. Leave `project` unset
(or use `"default"`) for zero-config local dev — an _implicit_ Project that
behaves permissively, exactly as before. A Project provisioned server-side
through the control-plane API is _declared_: it owns **matchmaking policies** and
may be locked down so clients can only use those policies.

### Join a Project via a policy

Instead of naming a session, declare a `project` and a `policy`. The server
matches your app into a session per the policy and the adapter auto-joins it —
**no client-side matchmaking**:

```typescript
const sf = starfishThree({
  url: "ws://localhost:8080/starfish",
  project: "studio-42",
  policy: "duos", // a declared matchmaking policy; omit to use the Project's default
  attributes: { language: "en" }, // optional matchmaking hints
});

await sf.start(); // connects → matched → lands in a session
```

### Pools (advanced)

For apps that drive session membership themselves, enter a pool and handle the
match manually. A _pool_ pairs peers into a shared session on the server; when
the server forms a group, `onMatch` fires with the matched peers and the session
to join, but you decide when to join it. `leavePool` detaches and stops matching.
Two forms:

```typescript
await sf.start();

// Policy-based — reference a declared policy by name (works in declared/lockdown
// Projects). The policy owns mode/groupSize/filter server-side.
await sf.joinPolicy(
  "duos",
  (match) => {
    console.log("matched with", match.peers, "→ joining", match.session);
    sf.client.join(match.session); // you decide when to join
  },
  { attributes: { skill: 5 } },
);

// Legacy ad-hoc — name the pool and supply config. Only works in implicit /
// non-lockdown Projects; a locked-down Project rejects it with `project.lockdown`.
sf.joinPool("lobby", (match) => {
  console.log("matched:", match.session);
  sf.client.join(match.session);
});

// Leave either kind by its name (the policy name doubles as the pool name).
sf.leavePool("duos");
```

`joinPool(pool, onMatch, options?)` takes an optional `PoolOptions`:

| Field        | Default  | Meaning                                                                                                                                               |
| ------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `groupSize`  | `2`      | How many peers a match groups together                                                                                                                |
| `mode`       | `"auto"` | Matchmaking strategy — see below                                                                                                                      |
| `attributes` | —        | This peer's own traits, advertised for others to match on                                                                                             |
| `filter`     | —        | Only match peers whose `attributes` contain these exact key/value pairs (where `attributes` describes _you_, `filter` describes the peers _you_ want) |

`mode` is one of:

- **`auto`** — the server pairs any waiting peers automatically.
- **`claim`** — a peer claims others into a group it forms.
- **`mutual`** — both sides must opt into each other before matching.
- **`propose`** — a peer proposes a match that others accept or decline.
- **`delegated`** — a designated matchmaker assigns the groups.

```typescript
sf.joinPool("ranked", onMatch, {
  groupSize: 4,
  mode: "mutual",
  attributes: { skill: "pro" },
  filter: { region: "eu" },
});
```

## Errors

Server errors surface as `StarfishError`, re-exported for convenience. Branch on
`err.code` to react to Project/policy conditions:

```typescript
import { StarfishError } from "@driangle/starfish-three";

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

## Mapping to the SDK

The adapter's verbs are ergonomic renames over `@driangle/starfish-client`. The raw client
is always reachable at `sf.client` if you need something the adapter doesn't expose:

| Adapter                   | SDK (`sf.client`)                                                 |
| ------------------------- | ----------------------------------------------------------------- |
| `on(topic, cb)`           | `subscribe(topic)` + `topic$(topic).subscribe(…)`                 |
| `emit(topic, payload)`    | `publish(topic, payload)`                                         |
| `stream(topic, payload)`  | `publish(topic, payload, { delivery: unreliable/unordered/rtc })` |
| `setShared` / `getShared` | `save({ scope: "session", op: "replace" })` / `get(…)`            |
| `onShared(key, cb)`       | `key$(key).subscribe(…)`                                          |
| `sendTo` / `broadcast`    | `send` / `broadcast`                                              |
| `joinPool` / `joinPolicy` | `pool.enter(pool, config)` / `pool.enter({ policy })`             |
| `leavePool`               | `pool.leave`                                                      |
| policy-based `start()`    | `connect` + `joinProject(project, { policy })`                    |

> **Note:** `sf.on(topic, cb)` subscribes to a **single topic**. The raw client's
> `sf.client.on(cb)` is different — it fires for **every** frame the client receives.
> `stream()` here is a _data_-plane call (unreliable topic publish); it is unrelated to the
> media-plane streams under `sf.media`.

## License

MIT
