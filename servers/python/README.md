# Starfish Python Server

Python (`asyncio` + `websockets`) server implementation for the Starfish protocol.

## Run

```bash
pip install -e .
python -m starfish_server --port 8080
```

The data plane is a WebSocket endpoint at `ws://<host>:<port>/starfish`.

## Control plane (Project provisioning)

Projects scope every session and pool (protocol spec §3.5). A Project referenced
but never provisioned is **implicit** (permissive, zero-config); one provisioned
through the control-plane API is **declared** (matchmaking policies, credential
`keys`, and an optional `lockdown` flag).

The control plane is an out-of-band HTTP REST API (spec §26), served on a
separate port and enabled only when a management key is configured:

```bash
python -m starfish_server --management-key <mgmt-key> --management-port 8081
# or: STARFISH_MANAGEMENT_KEY=<mgmt-key> python -m starfish_server
```

`/admin/projects` supports `POST` / `GET` / `GET :id` / `PATCH :id` / `DELETE :id`,
guarded by `Authorization: Bearer <mgmt-key>`.

## Test

```bash
pip install -e ".[dev]"
pytest
ruff check src/ tests/
```
