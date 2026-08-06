# Starfish Python SDK Examples

Scripts demonstrating each feature of the `starfish-client` Python SDK.

Every example declares a **Project** when constructing the client. The feature
examples use the implicit `starfish-examples` Project (zero-config, permissive —
no provisioning needed), while the pool-matchmaking example targets the declared
`starfish-matchmaking` Project, which must be provisioned first (see
[Provision the example Project](#provision-the-example-project)).

## Prerequisites

- Python 3.10+
- A running Starfish server at `ws://localhost:8080/starfish` (see [Go server instructions](../../servers/golang/README.md))

## Setup

```bash
# Install the SDK (from the repo root)
cd sdks/python && pip install -e . && cd ../..

# Or install from the examples directory
cd examples/python
pip install -r requirements.txt
```

## Examples

### Connection (`python connection.py`)

Client setup, WebSocket handshake, session join/leave, and connection state tracking.

**SDK features:** `StarfishClient`, `connect()`, `join()`, `leave()`, `disconnect()`, `connection_state`, `clients`

### Pub/Sub (`python pubsub.py`)

Two clients in the same session -- one publishes messages to a topic, the other receives them.

**SDK features:** `subscribe()`, `publish()`, `topic_stream()`, `unsubscribe()`

### Presence (`python presence.py`)

Two clients set and update presence data, observing each other's changes in real-time.

**SDK features:** `presence_set()`, `presence`, `peers`

### Shared State (`python shared_state.py`)

Collaborative state using replace, merge, and counter operations with version tracking.

**SDK features:** `state.set()`, `state.get()`, `state.changed`, `state.key_stream()`

### Clock Sync (`python clock_sync.py`)

Synchronized timing across clients using round-trip measurement and scheduled callbacks.

**SDK features:** `clock.sync()`, `clock.now()`, `clock.offset`, `at()`

### Pool Matchmaking (`python pool_matchmaking.py`)

Two clients join the declared `starfish-matchmaking` Project by matchmaking
policy name. Each calls `join_project(project, policy="duos")`: the SDK connects
declaring the Project, enters the named `auto` policy, awaits the server-minted
match, and joins the session. The two concurrent joins fill the groupSize-2
`duos` policy, so both clients land in the same session and then exchange a
message over pub/sub. There is no client-side pool creation or group sizing —
the policy is defined by the Project.

**SDK features:** `join_project(project, policy=...)`, `subscribe()`, `topic_stream()`, `publish()`

Unlike the feature examples, this one needs a server started with a management
key and the `starfish-matchmaking` Project provisioned first (see below).

#### Provision the example Project

The Python server exposes the control plane on a **separate management port**.
Start it with a management key and management port:

```bash
python -m starfish_server --management-key <key> --management-port 8081
```

Then provision the `starfish-matchmaking` Project (one `auto` policy named
`duos`, groupSize 2, default) with the repo helper:

```bash
../../scripts/provision-example-project.sh
```

The helper POSTs to `/admin/projects` on the server's admin base URL. Note that
the admin base URL differs by server: the Go and TypeScript servers serve it on
`:8080`, while the Python server serves it on the management port `:8081`.
