# Starfish TypeScript SDK

TypeScript/JavaScript client library for the
[Starfish](../../protocol/spec/starfish-v0.1.md) real-time communication protocol
— sessions, pub/sub topics, direct messaging, presence, shared state, pool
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
  project: "studio-42", // Project scope (see below)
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
client.connectionState$.subscribe((state) => console.log("connection:", state));
```

### Observables

The SDK exposes small observables — **not** RxJS. An `Observable<T>` holds a
current `.value` and notifies via `.subscribe(cb)`; an `EventStream<T>` is
fire-and-forget `.subscribe(cb)`. Both return an unsubscribe function.

```typescript
const off = client.peers$.subscribe((peers) => render(peers));
off(); // stop listening
```

## Projects and session instances

A **Project** isolates your sessions and pools from everyone else's — the same
session name in two Projects is two different rooms. Set it once at construction;
the effective Project assigned by the server is on `client.project`.

A Project referenced but never provisioned through the control-plane API is
_implicit_: fully permissive, exactly as before. A Project _declared_ via that
API can also own matchmaking policies and be locked down (see
[Pool matchmaking](#pool-matchmaking) and the protocol spec §3.5/§26).

An **instance** lets a stable session name be reused for distinct rooms over time
(e.g. one per event), without renaming.

```typescript
const client = new StarfishClient({
  server: "ws://localhost:8080/starfish",
  project: "studio-42",
});
await client.connect();
console.log(client.project); // "studio-42"

// A fresh instantiation of the same room name:
await client.join("main-stage", { instance: "2026-07-27-evening" });
```

Both default when omitted (`"default"` Project, `"default"` instance), so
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

## Shared state

Server-authoritative key/value state with optimistic concurrency:

```typescript
const res = await client.state.set({
  key: "score",
  scope: "session", // or "self"
  op: "replace", // "merge", "counter.add", "set.add", …
  value: 12,
});
// res.version is the new monotonic version.

const got = await client.state.get({ key: "score", scope: "session" });

client.state.changes$.subscribe((r) => console.log(r.key, r.value));
client.state.keyChanges$("score").subscribe((r) => console.log("score:", r.value));
```

## Pool matchmaking

Ad-hoc form — the client names the pool and supplies its config (works in
implicit and non-lockdown Projects):

```typescript
await client.pool.enter("distant-touch", { groupSize: 2, create: true });

client.pool.matched$.subscribe(({ session }) => {
  client.join(session); // the server-assigned session name
});

client.pool.leave("distant-touch");
```

Policy form — in a **declared** Project, reference a server-owned matchmaking
policy by name (or omit it for the Project's default policy). The policy owns
`mode`/`groupSize`/`filter`, so the client can't set them:

```typescript
await client.pool.enter({ policy: "duos", attributes: { language: "en" } });
```

Or use the one-call sugar to join a Project and land in a session — connect,
enter the named-or-default policy, and auto-join the matched session:

```typescript
const joined = await client.joinProject("studio-42", { policy: "duos" });
// `joined` is the session/join response; you're already in the matched session.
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
client.clock.runAt(serverTime, () => fireCue()); // schedule at a server time; returns a cancel handle
```

## WebRTC (optional)

Pass `rtc` in the options to enable peer-to-peer data channels; low-latency
messages and topic fanout then travel directly between peers with WebSocket
fallback. See `client.connectRTC`, `client.rtcPeers$`, and the media-plane API on
`client.media` (camera/mic/screen sharing, mesh now and SFU-ready).

## Error handling

Requests reject with a `StarfishError` carrying a machine-readable `code`
(e.g. `session.not_found`, `project.forbidden`, `project.lockdown`,
`pool.policy_not_found`, `session.ambiguous_instance`, `state.conflict`). The
`ServerErrorCode` union names the known server codes for type-safe branching:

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
      case "project.forbidden":
        // the server's authenticator denied this Project
        break;
      case "project.lockdown":
        // this Project only allows entry via a declared policy
        break;
    }
  }
}
```

## License

MIT
