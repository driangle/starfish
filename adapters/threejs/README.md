# Starfish Three.js Adapter

Three.js integration for [Starfish](https://github.com/driangle/starfish), built on the TypeScript SDK.

Adds realtime presence, peer lifecycle callbacks, topic messaging, shared data, and peer-to-peer communication to Three.js scenes.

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

## API

- **`starfishThree(options)`** / **`new StarfishThree(options)`** — create an adapter instance
- **`start()` / `stop()`** — connect/disconnect
- **`setPresence(data)`** — broadcast your state (throttled)
- **`peers`** / **`eachPeer(fn)`** — read other clients' presence
- **`on(topic, cb)` / `emit(topic, payload)`** — pub/sub messaging
- **`stream(topic, payload)`** — unreliable RTC delivery (ideal for high-frequency pose data)
- **`setShared(key, data)` / `getShared(key)` / `onShared(key, cb)`** — shared session data
- **`sendTo(peerId, payload)` / `broadcast(payload)`** — direct and broadcast messaging
- **`PeerManager`** — standalone peer lifecycle tracker with `onJoin`/`onUpdate`/`onLeave` callbacks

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
await sf.media.shareCamera(); // getUserMedia + share to the whole session

// Put a peer's live video on any material:
sf.media.onRemoteTexture((rt) => (cube.material.map = rt.texture));
```

**Sharing**

```typescript
sf.media.shareCamera(); // getUserMedia + share (audio + video)
sf.media.shareCanvas({ fps: 30 }); // share the WebGL canvas via captureStream
sf.media.share(stream, { topic: "stage" }); // share any MediaStream, scoped

// Scope options mirror the SDK: session (default), a subset via `{ to: [...] }`,
// or a media topic via `{ topic: "stage" }` (call sf.media.subscribeTopic first).
```

**Receiving**

```typescript
sf.media.remoteTextures(); // RemoteTexture[] — one per inbound stream
sf.media.remoteTexture(peerId); // that peer's texture, or undefined
sf.media.applyToMaterial(peerId, material); // set material.map to their video
sf.media.onRemoteTexture((rt) => console.log("joined:", rt.peerId));
sf.media.onRemoteTextureEnded((rt) => console.log("left:", rt.peerId));
```

Each `RemoteTexture` is `{ peerId, topic, stream, texture, video }`, where `texture`
is a `THREE.VideoTexture` you can assign to any material's `map`. Textures are
disposed automatically when a stream stops or a peer leaves.

## License

MIT
