# StarfishClient — Swift SDK

Native Swift client library for the Starfish realtime protocol. Provides async/await APIs for connection management, sessions, pub/sub topics, direct messaging, presence, shared state, clock synchronization, and events.

## Requirements

- Swift 5.9+
- iOS 16+ / macOS 13+ / tvOS 16+ / watchOS 9+

## Installation

Add to your `Package.swift`:

```swift
dependencies: [
    .package(path: "../path/to/sdks/swift")
]
```

Then add `"StarfishClient"` to your target's dependencies.

## Quick Start

```swift
import StarfishClient

// Create client
let client = StarfishClient(options: StarfishClientOptions(
    server: URL(string: "ws://localhost:8080/starfish")!,
    client: ClientIdentity(name: "my-app", role: "user")
))

// Connect and join a session. create: true makes this join-or-create; a bare
// join is join-only and throws session.not_found if the room doesn't exist yet.
try await client.connect()
try await client.join(session: "my-room", options: JoinOptions(create: true))

// Subscribe to a topic
try await client.topics.subscribe(topic: "chat")

// Listen for messages
Task {
    for await frame in client.topics.messages(forTopic: "chat") {
        print("Received: \(frame.payload)")
    }
}

// Publish a message
try client.topics.publish(topic: "chat", payload: AnyCodable(["text": "Hello!"]))

// Send a direct message
try client.messaging.send(to: "peer-client-id", payload: AnyCodable(["gesture": "wave"]))

// Broadcast to all peers
try client.messaging.broadcast(payload: AnyCodable("hey everyone"))

// Disconnect
client.disconnect()
```

## API Overview

### Connection

```swift
try await client.connect()          // Connect to server
client.disconnect()                  // Disconnect

// Observe connection state changes
for await state in client.connectionState {
    print("State: \(state)")  // .disconnected, .connecting, .connected, .reconnecting
}
```

### Sessions

```swift
try await client.join(session: "room", options: JoinOptions(name: "Alice"))
try client.leave()

// Observe connected clients
for await clients in client.clients { ... }
for await peers in client.peers { ... }     // Excludes self
```

### Projects and session instances

A **Project** is the isolation scope plus its declared configuration — the same
session name in two Projects is two different rooms. Declare it once at
construction (or at `connect`); the effective Project assigned by the server is
on `client.project`.

An **instance** lets a stable session name be reused for distinct rooms over time
(e.g. one per event), without renaming.

```swift
let client = StarfishClient(options: StarfishClientOptions(
    server: URL(string: "ws://localhost:8080/starfish")!,
    project: "studio-42"
))
try await client.connect()
print(client.project ?? "")   // "studio-42"

// A fresh instantiation of the same room name:
try await client.join(session: "main-stage", options: JoinOptions(instance: "2026-07-27-evening"))
```

Both default when omitted (`"default"` Project, `"default"` instance), so
single-tenant apps need not set either. A Project id that is never provisioned
behaves like the old permissive namespace (implicit mode); a Project provisioned
through the control-plane API carries declared matchmaking policies and optional
lockdown.

> **Provisioning lives server-side.** Declaring Projects and policies is done
> out-of-band via the HTTP control-plane API (`/admin/projects`, spec §26),
> guarded by a management key. That surface is intentionally **not** part of this
> client SDK — the client only *joins* Projects and references policies by name.

### Matchmaking

Join a Project and let the server route you into a session — no client-side
matchmaking. `join(project:policy:attributes:)` connects (declaring the
Project), enters the named policy (or the Project's `default` policy when omitted),
waits for the match, and joins the server-minted session in one call:

```swift
// One-call join: land in a session matched by the "duos" policy.
try await client.join(project: "studio-42", policy: "duos", attributes: ["language": "en"])

// Or enter a policy explicitly (e.g. to observe pool.matched yourself):
try await client.pool.enter(PoolPolicyEnterOptions(policy: "duos"))
for await match in client.pool.matched {
    try await client.join(session: match.session)
    break
}
```

The **ad-hoc** form — where the client names the pool and supplies its own
config — still works in implicit and non-lockdown Projects:

```swift
try await client.pool.enter("lobby", options: PoolEnterOptions(groupSize: 2, create: true))
```

Server-side errors surface as `StarfishError`; branch on the typed
`error.serverErrorCode` (a `ServerErrorCode?`, e.g. `.projectLockdown`,
`.poolPolicyNotFound`, `.poolPolicyRequired`). The raw wire string is on
`error.serverCode`.

### Topics (Pub/Sub)

```swift
try await client.topics.subscribe(topic: "events")
try client.topics.unsubscribe(topic: "events")
try client.topics.publish(topic: "events", payload: AnyCodable(["action": "fire"]))

for await frame in client.topics.messages(forTopic: "events") {
    print("From \(frame.header.from ?? "?"): \(frame.payload ?? [:])")
}
```

### Direct Messaging

```swift
try client.messaging.send(to: "client-id", payload: AnyCodable("hello"))
try client.messaging.send(to: .multiple(["a", "b"]), payload: AnyCodable("hi"))
try client.messaging.broadcast(payload: AnyCodable("hey"))
```

### Presence

```swift
try client.presence.set(AnyCodable(["status": "online"]))

for await presenceMap in client.presence.presenceUpdates {
    for (clientId, data) in presenceMap {
        print("\(clientId): \(data)")
    }
}
```

### Shared State

```swift
// Set state
let result = try await client.state.set(SetOptions(
    key: "game-state",
    scope: .session,
    op: .merge,
    value: AnyCodable(["score": 100])
))

// Get state
let current = try await client.state.get(key: "game-state", scope: .session)

// Observe changes
for await change in client.state.changes(forKey: "game-state") {
    print("Version \(change.version): \(change.value)")
}
```

### Clock Synchronization

```swift
try await client.clock.sync()
let serverTime = client.clock.now()

// Schedule at server time
client.at(serverTime: serverTime + 5000) {
    print("5 seconds on server clock")
}
```

### Events

```swift
// All events
for await frame in client.events() { ... }

// Filtered events
for await frame in client.events(filter: EventFilter(method: "message", topic: "chat")) {
    print("Chat message: \(frame.payload)")
}

// Callback-based
let unsub = client.on { frame in
    print("Event: \(frame.header.resource).\(frame.header.method)")
}
unsub() // Stop listening
```

### Reconnection

Auto-reconnection is enabled by default with exponential backoff:

```swift
let client = StarfishClient(options: StarfishClientOptions(
    server: url,
    reconnect: ReconnectOptions(
        enabled: true,
        maxRetries: 10,
        baseDelay: 1.0,    // seconds
        maxDelay: 30.0     // seconds
    )
))
```

### Custom WebSocket Transport

Provide a custom WebSocket implementation for testing or alternative transports:

```swift
let client = StarfishClient(options: StarfishClientOptions(
    server: url,
    webSocketFactory: { url in
        MyCustomWebSocket(url: url)
    }
))
```

Your transport must conform to the `WebSocketTransport` protocol:

```swift
public protocol WebSocketTransport: Sendable {
    func send(_ string: String) async throws
    func receive() async throws -> String
    func close(code: URLSessionWebSocketTask.CloseCode) async
}
```

## State Operations

The `StateOp` enum supports these operations on shared state:

| Operation | Description |
|-----------|-------------|
| `.replace` | Replace entire value |
| `.merge` | Shallow merge object |
| `.setAdd` | Add item to set |
| `.setRemove` | Remove item from set |
| `.listAdd` | Append to list |
| `.listRemove` | Remove from list |
| `.counterAdd` | Increment counter |
| `.delete` | Remove key entirely |

## Testing

Run tests:

```bash
swift test --package-path sdks/swift
```
