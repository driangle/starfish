# Starfish TypeScript SDK Examples

Node.js scripts demonstrating each feature of the `@starfish/client` SDK.

Every example declares a `project` at connect time. The feature examples use the
implicit, zero-config `starfish-examples` Project (no provisioning needed). The
**Pool Matchmaking** example and the **Duet** scenario use a _declared_ Project,
`starfish-matchmaking`, which must be provisioned out-of-band — see
[Provision the example Project](#provision-the-example-project).

## Prerequisites

- Node.js 18+
- A running Starfish server at `ws://localhost:8080/starfish` (see [Go server instructions](../../servers/golang/README.md))

## Setup

```bash
# Build the SDK
cd sdks/typescript && npm install && npm run build && cd ../..

# Install example dependencies and build
cd examples/typescript
npm install
npm run build
```

## Examples

### Connection (`npm run connection`)

Client setup, WebSocket handshake, session join/leave, and connection state tracking.

**SDK features:** `StarfishClient`, `connect()`, `join()`, `leave()`, `disconnect()`, `connectionState$`, `clients$`

### Pub/Sub (`npm run pubsub`)

Two clients in the same session -- one publishes messages to a topic, the other receives them.

**SDK features:** `subscribe()`, `publish()`, `topic$()`, `unsubscribe()`

### Presence (`npm run presence`)

Two clients set and update presence data, observing each other's changes in real-time.

**SDK features:** `presence.set()`, `presence$`, `peers$`

### Shared State (`npm run shared-state`)

Collaborative state using replace, merge, and counter operations with version tracking.

**SDK features:** `state.set()`, `state.get()`, `state.changes$`, `state.keyChanges$()`

### Clock Sync (`npm run clock-sync`)

Synchronized timing across clients using round-trip measurement and scheduled callbacks.

**SDK features:** `clock.sync()`, `clock.now()`, `clock.offset`, `at()`

### Realtime Media (`npm run media-sharing`)

Two clients open a WebRTC mesh link; client A shares a generated video track to the
whole **session** and a second track on a **topic**, then exercises the `Publication`
handle (`setEnabled` mute, `replaceTrack`, `stop`). Client B logs each received
`RemoteStream { peerId, topic }` from `media.on("stream")` / `media.remote$`, and sees
`streamended` when the link is torn down.

**SDK features:** `client.media.share()` (session + topic scope), `Publication`,
`media.subscribe()`, `media.on("stream" | "streamended")`, `media.remote$`,
`connectRTC()`, `getPeerConnection()`

> **Browser vs. Node.** The media plane needs a WebRTC runtime with `MediaStream`
> support. A browser has this built in — you would source the stream from
> `navigator.mediaDevices.getUserMedia()` or `canvas.captureStream()` and pass the
> built-in `RTCPeerConnection` as `rtc.factory`. Plain Node has neither, so this example
> depends on [`@roamhq/wrtc`](https://www.npmjs.com/package/@roamhq/wrtc): a small
> factory shim (`src/node-webrtc.ts`) and a generated video track (`src/synthetic-video.ts`)
> let the two in-process clients exchange media headlessly. See the
> [Realtime Media recipe](../../docs/cookbook/realtime-media.md) for the browser API.

### Video Feedback (`npm run media-feedback`)

Two clients run a closed video-feedback loop: client A seeds a "camera", client B
filters what it receives and streams the result back, client A filters that and
streams it back, and so on — the same pixels circulate `A → B → A → B`, re-filtered
every hop (video feedback, distributed over the mesh). Each client both **receives**
the peer's stream (`media.on("stream")`) and **publishes** its own (`media.share`) at
once. Each owns a single output track shared once, whose source flips from a seed
pattern to the filtered inbound frames the moment the peer's stream arrives — so the
loop stays a single circulating stream with no per-frame renegotiation.

**SDK features:** simultaneous `media.share()` (audience scope) + `media.on("stream")`,
`Publication`, `connectRTC()`

> **Browser vs. Node.** In a browser the "alter it" step is a GLSL/WebGL canvas pass and
> the stream comes from `canvas.captureStream()`. Plain Node has no canvas/WebGL, so this
> example filters raw I420 frames (`src/frame-filter.ts`) and drives the loop headlessly
> through [`@roamhq/wrtc`](https://www.npmjs.com/package/@roamhq/wrtc)'s `RTCVideoSink` /
> `RTCVideoSource` (`src/video-feedback.ts`). With nothing to watch, each client logs the
> average luma of the frames it forwards so you can see the loop advance.

### Pool Matchmaking (`npm run pool-matchmaking`)

Two clients join the `duos` matchmaking policy of the declared
`starfish-matchmaking` Project concurrently. The server pairs them, mints a
single session both land in, and they exchange a pub/sub ping/pong. There is no
client-side pool creation, group size, or staging session — matchmaking is
driven entirely by the server-side policy the Project was provisioned with.

**SDK features:** `joinProject(project, { policy })`, `subscribe()`, `publish()`, `topic$()`

> **Requires a provisioned Project.** This example needs a server started with a
> management key and the `starfish-matchmaking` Project provisioned. See
> [Provision the example Project](#provision-the-example-project).

#### Provision the example Project

The matchmaking example and the Duet scenario use the declared
`starfish-matchmaking` Project, provisioned with one `auto` policy named `duos`
(groupSize 2, the default policy). To set it up:

1. Start the server with a management key so the admin API is enabled:

   ```bash
   # from servers/golang/
   go run ./cmd/starfish-server --mgmt-key <key>
   ```

2. Provision the Project by running the repo helper (which POSTs the Project and
   its `duos` policy to the server's `/admin/projects` admin API):

   ```bash
   # from examples/typescript/
   MGMT_KEY=<key> ../../scripts/provision-example-project.sh
   ```

The implicit `starfish-examples` Project used by the feature examples needs no
provisioning.

## Scenarios

Larger, end-to-end examples that each dramatize one creative project and combine
several SDK features. Every scenario lives in its own folder under `src/scenarios/`
with a dedicated README. They mirror the [documentation scenarios](../../docs/scenarios/).

| Scenario                                                 | Run                               | Features                                                               |
| -------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------- |
| [Constellation](src/scenarios/constellation/README.md)   | `npm run scenario:constellation`  | Presence, broadcast, clock sync                                        |
| [Duet](src/scenarios/duet/README.md)                     | `npm run scenario:duet`           | Project matchmaking, WebRTC (WS fallback in Node), unreliable delivery |
| [The Long Mural](src/scenarios/the-long-mural/README.md) | `npm run scenario:the-long-mural` | Shared state ops, scopes, optimistic concurrency                       |
| [Chorus](src/scenarios/chorus/README.md)                 | `npm run scenario:chorus`         | Presence, broadcast, `latest`/`critical` delivery, clock sync          |
| [Wander](src/scenarios/wander/README.md)                 | `npm run scenario:wander`         | Direct messaging, request/reply                                        |
