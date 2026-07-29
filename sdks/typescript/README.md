# Starfish TypeScript SDK

TypeScript/JavaScript client library for the
[Starfish](../../protocol/spec/starfish-v0.1.md) real-time communication protocol
— sessions, pub/sub topics, direct messaging, presence, shared data, pool
matchmaking, and an optional WebRTC data/media plane over a single WebSocket
control plane. Runs in the browser and in Node.

## Installation

```bash
npm install @driangle/starfish-client
```

```typescript
import { StarfishClient } from "@driangle/starfish-client";
```

In the browser the global `WebSocket` is used automatically. In Node, supply one
via the `ws` option (see [Connecting](#connecting)).

## Quick start

```typescript
import { StarfishClient } from "@driangle/starfish-client";

const client = new StarfishClient({
  server: "ws://localhost:8080/starfish",
  client: { name: "projector-left", role: "visuals" },
});

await client.connect();
await client.join("show-abc", { create: true });

// Receive on a topic...
client.subscribe("lights", (frame) => {
  console.log("lights:", frame.payload);
});

// ...and publish to it.
client.publish("lights", { cue: "blackout" });
```

## Connecting

```typescript
const client = new StarfishClient({
  server: "ws://localhost:8080/starfish",
  namespace: "studio-42", // isolation scope (see below)
  client: { name: "cam", role: "sensor" },
  auth: { type: "token", token: "…" }, // optional
  reconnect: { enabled: true }, // optional
  rtc: {/* … */}, // optional WebRTC data plane
});

await client.connect();
```

**In Node**, pass a WebSocket implementation:

```typescript
import WebSocket from "ws";

const client = new StarfishClient({
  server: "ws://localhost:8080/starfish",
  ws: (url) => new WebSocket(url),
});
```

State is a `"disconnected" | "connecting" | "connected" | "reconnecting"`
observable. Reconnection is automatic when `reconnect.enabled` is set; the client
restores its session, pool, topic, and presence memberships via a resume token.

```typescript
client.connection$.subscribe((state) => console.log("connection:", state));
```

### Observables

The SDK exposes small observables — **not** RxJS. An `Observable<T>` holds a
current `.value` and notifies via `.subscribe(cb)`; an `EventStream<T>` is
fire-and-forget `.subscribe(cb)`. Both return an unsubscribe function.

```typescript
const off = client.peers$.subscribe((peers) => render(peers));
off(); // stop listening
```

## Namespaces and session instances

A **namespace** isolates your sessions and pools from everyone else's — the same
session name in two namespaces is two different rooms. Set it once at
construction; the effective namespace assigned by the server is on
`client.namespace`.

An **instance** lets a stable session name be reused for distinct rooms over time
(e.g. one per event), without renaming.

```typescript
const client = new StarfishClient({
  server: "ws://localhost:8080/starfish",
  namespace: "studio-42",
});
await client.connect();
console.log(client.namespace); // "studio-42"

// A fresh instantiation of the same room name:
await client.join("main-stage", { instance: "2026-07-27-evening" });
```

Both default when omitted (`"default"` namespace, `"default"` instance), so
single-tenant apps need not set either.

## Sessions

```typescript
const res = await client.join("show-abc", {
  create: true,
  name: "dancer-1",
  role: "performer",
  meta: { color: "red" },
});

client.clients$.value; // everyone in the session
client.peers$.value; // everyone except you

await client.leave();
```

## Topics (pub/sub)

```typescript
await client.subscribe("pose", (frame) => console.log(frame.payload));
client.publish("pose", { x: 0.4, y: 0.8 });
await client.unsubscribe("pose");

// Or consume as a stream:
client.topic$("pose").subscribe((frame) => console.log(frame.payload));
```

## Direct messaging & broadcast

```typescript
client.send("client_b912", { gesture: "freeze" });
client.broadcast({ cue: "start" });

client.messages$.subscribe((frame) => {
  console.log("from", frame.header.from, frame.payload);
});
client.messagesFrom$("client_b912").subscribe((frame) => {
  /* … */
});
```

## Presence

Ephemeral, full-replace per-client state scoped to the session:

```typescript
client.presence.set({ role: "dancer", x: 0.4, y: 0.8 });

client.presence$.subscribe((all) => render(all)); // Map<clientId, presence>
```

## Shared data

Server-authoritative key/value state with optimistic concurrency:

```typescript
const res = await client.save({
  key: "score",
  scope: "session", // or "self"
  op: "replace", // "merge", "counter.add", "set.add", …
  data: 12,
});
// res.version is the new monotonic version.

const got = await client.get({ key: "score", scope: "session" });

client.changed$.subscribe((r) => console.log(r.key, r.data));
client.key$("score").subscribe((r) => console.log("score:", r.data));
```

## Pool matchmaking

```typescript
await client.pool.enter("distant-touch", { groupSize: 2 });

client.pool.matched$.subscribe(({ session }) => {
  client.join(session); // the server-assigned session name
});

client.pool.leave("distant-touch");
```

Claim-based modes (`claim`, `mutual`, `propose`) and delegated matchmaking are
also supported via `pool.claim` / `accept` / `reject` / `assign` and the
`pool.members$` observable.

## Events

`events$` yields any frame matching a filter; `on` receives every frame. Both
return an unsubscribe function.

```typescript
const off = client
  .events$({ resource: "session", method: "connected" })
  .subscribe((frame) => console.log("joined:", frame.payload));
off();
```

## Clock sync

```typescript
await client.clock.sync(); // samples round-trip offset
client.clock.now(); // estimated server time (ms)
client.clock.offset; // current offset (ms)
client.clock.at(serverTime, () => fireCue()); // schedule at a server time
```

## WebRTC (optional)

Pass `rtc` in the options to enable peer-to-peer data channels; low-latency
messages and topic fanout then travel directly between peers with WebSocket
fallback. See `client.connectRTC`, `client.rtcPeers$`, and the media-plane API on
`client.media` (camera/mic/screen sharing, mesh now and SFU-ready).

## Error handling

Requests reject with a `StarfishError` carrying a machine-readable `code`
(e.g. `session.not_found`, `namespace.forbidden`, `session.ambiguous_instance`,
`data.conflict`):

```typescript
import { StarfishError } from "@driangle/starfish-client";

try {
  await client.join("show-abc", { create: false });
} catch (err) {
  if (err instanceof StarfishError) {
    switch (err.code) {
      case "session.not_found":
        // pass { create: true } to create it
        break;
      case "namespace.forbidden":
        // the server's authenticator denied this namespace
        break;
    }
  }
}
```

## License

MIT
