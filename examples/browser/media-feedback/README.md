# Starfish Browser Example — Networked GLSL Video Feedback

The browser counterpart of [`examples/typescript`'s `media-feedback`](../../typescript/src/media-feedback.ts).
Two browser tabs run a closed video-feedback loop over the Starfish media plane: each
tab shares its shader canvas and, on receiving the peer's stream, feeds it back through
its own **GLSL** pass. The same frames circulate `A → B → A → B`, zooming and
hue-shifting a little more every hop — the classic video-feedback tunnel, distributed
over the network instead of a camera pointed at its own monitor.

Unlike the headless Node example (which shifts raw I420 luma because Node has no GPU),
this one does the real thing: a WebGL fragment shader on `canvas.captureStream()`.

## What it demonstrates

- `client.media.share()` and `client.media.on("stream")` running **at the same time** —
  each client publishes its own stream while consuming the peer's, over one
  bidirectional `RTCPeerConnection`.
- The single-canvas pattern: one `canvas.captureStream()` shared once, whose *source*
  flips from a seed (procedural pattern or webcam) to the inbound peer video — so the
  loop stays one circulating stream with no per-frame renegotiation.
- `connectRTC()` to establish the mesh link that media rides.
- The client declares the implicit, zero-config `starfish-examples` Project at
  connect time, then joins the `media-feedback` session directly.

## Prerequisites

- A running Starfish server at `ws://localhost:8080/starfish`
  (see [Go server instructions](../../../servers/golang/README.md)).
- Node.js (for the SDK build and the static file server).

## Run

```bash
# From the repo root: build the SDK first.
cd sdks/typescript && npm install && npm run build && cd ../..

# Bundle the SDK to a browser global and serve this example.
cd examples/browser/media-feedback
npm install
npm run serve      # builds starfish-client.global.js, then serves on http://localhost:3000
```

Open the served URL in **two browser tabs**. Each tab joins the `media-feedback`
session, connects an RTC link to the other, and starts circulating video. The loop
runs on a procedural seed pattern out of the box; click **Use my camera** in one tab
to seed it with a live webcam.

## Files

| File | Responsibility |
|------|----------------|
| `gl-feedback.js`  | The WebGL/GLSL pipeline: render a source through the feedback shader, expose `canvas.captureStream()`. |
| `feedback.js`     | Starfish wiring: connect, share the canvas, feed each inbound stream into the shader. |
| `index.html`      | Canvas, inbound preview, and status HUD. |
| `entry.js` / `build.js` | esbuild bundling of the SDK into `starfish-client.global.js` (`window.Starfish`). |

> **Loop rate.** Each generation advances one network round-trip (RTT + encode/decode +
> shader), not at 60fps — the same latency note as the Node example. On a mesh this is
> low, and the canvas keeps re-rendering the last frame between arrivals, so the loop
> degrades gracefully rather than stalling.
