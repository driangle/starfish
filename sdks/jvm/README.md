# StarfishClient — JVM (Kotlin) SDK

Kotlin client library for the Starfish realtime protocol. Provides coroutine- and
`Flow`-based APIs for connection management, sessions, pub/sub topics, direct
messaging, presence, shared state, clock synchronization, and events over
WebSocket.

Interoperates with Java consumers. Covers the WebSocket data plane; the
WebRTC/media plane is planned separately.

## Requirements

- JDK 17+
- Kotlin 2.1+ (for Kotlin consumers)

## Installation

This SDK lives in the monorepo and is built with Gradle. Add it as a dependency
(published coordinates: `com.starfish:starfish-client`) or include the build.

## Quick Start

```kotlin
import com.starfish.client.*
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

val client = StarfishClient(
    StarfishClientOptions(
        server = "ws://localhost:8080/starfish",
        client = ClientIdentity(name = "my-app", role = "user"),
    ),
)

// Connect and join a session
client.connect()
client.join("my-room", JoinOptions(create = true))

// Subscribe and listen
client.subscribe("chat")
scope.launch {
    client.topic("chat").collect { frame ->
        println("From ${frame.header.from}: ${frame.payload}")
    }
}

// Publish
client.publish("chat", buildJsonObject { put("text", "Hello!") })

// Direct message and broadcast
client.send("peer-client-id", buildJsonObject { put("gesture", "wave") })
client.broadcast(buildJsonObject { put("text", "hey everyone") })

client.disconnect()
```

## API Overview

### Connection

```kotlin
client.connect()                       // suspend: handshake, returns welcome frame
client.connect("my-project")           // declare the Project to bind at the handshake
client.disconnect()
client.connectionState                 // StateFlow<ConnectionState>
client.clientId                        // assigned by the server
client.project                         // effective Project, echoed from the welcome
```

Auto-reconnect with exponential backoff is on by default; configure via
`ReconnectOptions` (or disable with `ReconnectOptions(enabled = false)`).
Reconnection resumes the session with the server-issued resume token.

### Sessions

```kotlin
client.join("room", JoinOptions(name = "Alice", instance = "evening"))
client.leave()
client.clients                         // StateFlow<List<ClientInfo>>
client.peers                           // excludes self
```

A **Project** (declared via `StarfishClientOptions(project = …)` or `connect(project)`)
scopes your sessions and pools; the server binds it at the handshake and echoes it
back on `client.project`. An **instance** lets a stable session name be reused for
distinct rooms over time. Both default to `"default"`.

A Project provisioned through the control-plane API is *declared* (it owns
matchmaking policies and may be locked down); one that has not is *implicit* and
behaves permissively. The client SDK only references a Project — provisioning is a
separate control-plane (HTTP) surface the SDK never touches.

### Pool Matchmaking

Enter a pool to be matched into a session (§7). Two forms: **policy-based** (the
Project owns the matchmaking policy) and **ad-hoc** (the client supplies the config;
implicit / non-lockdown Projects only).

```kotlin
// Policy-based: reference a declared policy, or omit it for the Project default
client.pool.enter(PoolPolicyEnterOptions(policy = "duos"))
client.pool.enter()                    // default policy

// Ad-hoc: name the pool and its config
client.pool.enter("lobby", PoolEnterOptions(groupSize = 2))

client.pool.matched                    // SharedFlow<PoolMatchedEvent>
client.pool.members                    // StateFlow<List<PoolMember>>
client.pool.leave("duos")

// One call: connect + match + join the minted session (auto policies)
client.joinProject("my-project", JoinProjectOptions(policy = "duos"))
```

### Topics (Pub/Sub)

```kotlin
client.subscribe("events")
client.unsubscribe("events")
client.publish("events", buildJsonObject { put("action", "fire") })
client.topic("events")                 // SharedFlow<StarfishFrame>
```

### Direct Messaging & Broadcast

```kotlin
client.send("client-id", payload)
client.send(FrameTarget.Multiple(listOf("a", "b")), payload)
client.broadcast(payload)
client.messages                        // SharedFlow<StarfishFrame> (direct deliveries)
```

### Presence

```kotlin
client.presenceSet(buildJsonObject { put("status", "online") })
client.presenceStream                  // StateFlow<Map<String, JsonObject>>
```

### Shared State

```kotlin
val result = client.state.set(SetOptions(
    key = "game-state",
    scope = StateScope.SESSION,
    op = StateOp.MERGE,
    value = buildJsonObject { put("score", 100) },
))
val current = client.state.get("game-state", StateScope.SESSION)
client.state.flow("game-state")        // SharedFlow<StateResult>
```

Operations: `REPLACE`, `MERGE`, `SET_ADD`, `SET_REMOVE`, `LIST_ADD`,
`LIST_REMOVE`, `COUNTER_ADD`, `DELETE`. Pass `expectedVersion` for optimistic
concurrency; a mismatch throws a `StarfishException` with code `state.conflict`.

### Clock

```kotlin
client.clock.sync()                    // suspend: NTP-style, median of samples
client.clock.now()                     // estimated server time (epoch ms)
client.clock.offset
client.at(serverTime = client.clock.now() + 5000) { /* runs at server time */ }
```

### Events

```kotlin
client.events(EventFilter(resource = "topic", method = "message"))  // Flow
val unsub = client.on { frame -> println(frame.header.method) }
unsub()
```

### Custom WebSocket Transport

Inject a transport (e.g. for testing) via `webSocketFactory`:

```kotlin
StarfishClientOptions(server = url, webSocketFactory = { u -> MyTransport(u) })
```

Implement the `WebSocketTransport` interface (`send`, `receive`, `close`).

## Testing

```bash
./gradlew test              # unit tests (no server needed)
make test-sdk-jvm-golang    # integration tests against the Go server (from repo root)
```
