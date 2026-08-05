# Starfish Python SDK

Python client library for the Starfish realtime protocol.

## Installation

```bash
pip install starfish-client
```

## Quick Start

```python
import asyncio
from starfish import JoinOptions, StarfishClient, StarfishClientOptions

async def main():
    client = StarfishClient(StarfishClientOptions(server="ws://localhost:8080/starfish"))
    await client.connect()
    # create=True makes this join-or-create; a bare join is join-only and
    # errors with session.not_found if the session doesn't exist yet.
    await client.join("my-session", JoinOptions(create=True))

    # Subscribe to a topic
    await client.subscribe("chat", lambda frame: print(frame))

    # Publish a message
    await client.publish("chat", {"text": "Hello!"})

asyncio.run(main())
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

```python
from starfish import StarfishClient, StarfishClientOptions
from starfish.session import JoinOptions

client = StarfishClient(
    StarfishClientOptions(server="ws://localhost:8080/starfish", project="studio-42")
)
await client.connect()
print(client.project)  # "studio-42"

# A fresh instantiation of the same room name:
await client.join("main-stage", JoinOptions(instance="2026-07-27-evening"))
```

Both default when omitted (`"default"` Project, `"default"` instance), so
single-tenant apps need not set either.

## Pool matchmaking

Ad-hoc form — the client names the pool and supplies its config (works in
implicit and non-lockdown Projects):

```python
from starfish import PoolEnterOptions

await client.pool_enter(PoolEnterOptions(pool="distant-touch", group_size=2, create=True))

client.pool_matched.subscribe(
    lambda match: asyncio.create_task(client.join(match.session))
)

await client.pool_leave("distant-touch")
```

Policy form — in a **declared** Project, reference a server-owned matchmaking
policy by name (or omit it for the Project's default policy). The policy owns
`mode`/`group_size`/`filter`, so the client can't set them:

```python
from starfish import PoolPolicyEnterOptions

await client.pool_enter(PoolPolicyEnterOptions(policy="duos", attributes={"language": "en"}))
```

Or use the one-call sugar to join a Project and land in a session — connect,
enter the named-or-default policy, and auto-join the matched session:

```python
joined = await client.join_project("studio-42", policy="duos")
# `joined` is the session/join response; you're already in the matched session.
```

The control-plane admin API (provisioning Projects and declaring policies) is
**not** part of this client SDK — it lives server/dashboard side. Clients only
reference policies by name.

## Error handling

Requests raise a `StarfishRequestError` carrying a machine-readable `code`
(e.g. `session.not_found`, `project.forbidden`, `project.lockdown`,
`pool.policy_not_found`, `pool.policy_required`, `state.conflict`). The
`ServerErrorCode` alias names the known server codes.

```python
from starfish import StarfishClient, StarfishRequestError
from starfish.session import JoinOptions

try:
    await client.join("show-abc", JoinOptions(create=False))
except StarfishRequestError as err:
    if err.code == "session.not_found":
        pass  # pass create=True to create it
    elif err.code == "project.forbidden":
        pass  # the server's authenticator denied this Project
    elif err.code == "project.lockdown":
        pass  # this Project only allows entry via a declared policy
```

## License

MIT
