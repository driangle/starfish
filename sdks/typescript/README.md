# Starfish TypeScript SDK

TypeScript client library for the Starfish realtime protocol.

## Installation

```bash
npm install @driangle/starfish-client
```

## Quick Start

```typescript
import { StarfishClient } from "@driangle/starfish-client";

const client = new StarfishClient({ url: "ws://localhost:4040" });
await client.connect();
await client.join("my-session");

// Subscribe to a topic
client.subscribe("chat", (frame) => console.log(frame));

// Publish a message
await client.publish("chat", { text: "Hello!" });
```

## Namespaces and session instances

A **namespace** isolates your sessions and pools from everyone else's — the same
session name in two namespaces is two different rooms. Set it once at
construction; the effective namespace assigned by the server is on
`client.namespace`.

An **instance** lets a stable session name be reused for distinct rooms over
time (e.g. one per event), without renaming.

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

## License

MIT
