# Video Mesh

Every peer shares their webcam and renders everyone else's video onto the p5
canvas — a full mesh, no server-side media.

## What it shows

- `media: true` enables the WebRTC media plane.
- The adapter auto-links an RTC connection to each peer, so a single
  `sf.media.share(stream)` reaches the whole session.
- Inbound streams surface as draw-ready `RemoteVideo` objects; the sketch
  iterates `sf.media.remoteVideos()` and `image()`s each one.
- Streams clean up automatically when a peer leaves.

## Run it

1. Start a [Starfish server](../../../../servers) on `ws://localhost:8080`.
2. Serve this folder (the sketch loads the adapter from `../../dist`, so build
   it first with `npm run build` in `adapters/p5js/`):
   ```bash
   npx serve adapters/p5js
   ```
3. Open `examples/video-mesh/index.html` in **two or more** browser tabs and
   allow camera access in each.
