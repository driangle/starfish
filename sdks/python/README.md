# Starfish Python SDK

Python client library for the Starfish realtime protocol.

## Installation

```bash
pip install starfish-client
```

## Quick Start

```python
import asyncio
from starfish import StarfishClient, StarfishClientOptions

async def main():
    client = StarfishClient(StarfishClientOptions(server="ws://localhost:8080/starfish"))
    await client.connect()
    await client.join("my-session")

    # Subscribe to a topic
    await client.subscribe("chat", lambda frame: print(frame))

    # Publish a message
    await client.publish("chat", {"text": "Hello!"})

asyncio.run(main())
```

## Namespaces and session instances

A **namespace** isolates your sessions and pools from everyone else's — the same
session name in two namespaces is two different rooms. Set it once at
construction; the effective namespace assigned by the server is on
`client.namespace`.

An **instance** lets a stable session name be reused for distinct rooms over time
(e.g. one per event), without renaming.

```python
from starfish import StarfishClient, StarfishClientOptions
from starfish.session import JoinOptions

client = StarfishClient(
    StarfishClientOptions(server="ws://localhost:8080/starfish", namespace="studio-42")
)
await client.connect()
print(client.namespace)  # "studio-42"

# A fresh instantiation of the same room name:
await client.join("main-stage", JoinOptions(instance="2026-07-27-evening"))
```

Both default when omitted (`"default"` namespace, `"default"` instance), so
single-tenant apps need not set either.

## License

MIT
