# Video Textures

Every peer shares their webcam, and each remote stream renders as a
`THREE.VideoTexture` on a spinning cube — a live 3D video wall, no server-side
media.

## What it shows

- The scene declares the implicit, zero-config `starfish-examples` Project and
  joins the `video-textures-demo` session directly.
- `media: { three: THREE }` enables the WebRTC media plane (the adapter needs the
  `THREE` module object to build video textures without importing `three` itself).
- The adapter auto-links an RTC connection to each peer, so a single
  `sf.media.share(stream)` reaches the whole session.
- Inbound streams surface as ready-to-use `RemoteTexture` objects; the scene
  drops each `rt.texture` onto a cube via `onRemoteTexture` / `onRemoteTextureEnded`.
- Textures dispose automatically when a peer leaves.

## Run it

1. Start a [Starfish server](../../../servers) on `ws://localhost:8080`.
2. From `examples/threejs/`, build the adapter global and serve:
   ```bash
   npm run serve
   ```
3. Open `http://localhost:3000/video-textures/` in **two or more** browser tabs
   and allow camera access in each.
