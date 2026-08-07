"""End-to-end: provision a Project over the control plane, then drive
policy-based matchmaking over real WebSocket connections."""

from __future__ import annotations

import asyncio
import json

import pytest
import websockets

from starfish_server import StarfishConfig, StarfishServer
from tests.test_admin_server import http_request

MGMT_KEY = "test-mgmt-key"


@pytest.fixture
async def server():
    config = StarfishConfig(
        port=0,
        management_key=MGMT_KEY,
        management_port=0,
        heartbeat_interval_ms=60_000,
        heartbeat_timeout_ms=60_000,
    )
    srv = StarfishServer(config)
    await srv.start()
    srv.config.port = srv._server.sockets[0].getsockname()[1]
    yield srv
    await srv.shutdown()


async def hello(ws, project=None, auth=None):
    payload = {"versions": [1], "client": {"name": "test"}}
    if project is not None:
        payload["project"] = project
    if auth is not None:
        payload["auth"] = auth
    await ws.send(
        json.dumps(
            {
                "header": {
                    "id": "h1",
                    "resource": "client",
                    "method": "hello",
                    "kind": "request",
                },
                "payload": payload,
            }
        )
    )
    return json.loads(await ws.recv())


async def enter_policy(ws, policy=None):
    payload = {} if policy is None else {"policy": policy}
    await ws.send(
        json.dumps(
            {
                "header": {
                    "id": "e1",
                    "resource": "pool",
                    "method": "enter",
                    "kind": "request",
                },
                "payload": payload,
            }
        )
    )
    return json.loads(await ws.recv())


@pytest.mark.asyncio
async def test_provision_then_policy_matchmaking(server):
    # Provision a declared Project with a default auto policy via the control plane.
    status, _ = await http_request(
        server.admin_port,
        "POST",
        "/admin/projects",
        body={
            "id": "studio-42",
            "policies": [
                {"name": "duos", "mode": "auto", "groupSize": 2, "default": True}
            ],
        },
    )
    assert status == 201

    ws1 = await websockets.connect(f"ws://localhost:{server.config.port}/starfish")
    ws2 = await websockets.connect(f"ws://localhost:{server.config.port}/starfish")
    try:
        w1 = await hello(ws1, project="studio-42")
        assert w1["payload"]["project"] == "studio-42"
        await hello(ws2, project="studio-42")

        entered = await enter_policy(ws1)  # default policy
        assert entered["payload"]["status"] == "ok"
        assert entered["payload"]["pool"] == "duos"
        await enter_policy(ws2)

        # Both clients receive a server-minted matched session.
        matched = json.loads(await asyncio.wait_for(ws1.recv(), timeout=2))
        assert matched["header"]["method"] == "matched"
        assert "session" in matched["payload"]
    finally:
        await ws1.close()
        await ws2.close()


@pytest.mark.asyncio
async def test_lockdown_rejects_ad_hoc_over_the_wire(server):
    status, _ = await http_request(
        server.admin_port,
        "POST",
        "/admin/projects",
        body={
            "id": "locked",
            "lockdown": True,
            "policies": [
                {"name": "duos", "mode": "auto", "groupSize": 2, "default": True}
            ],
        },
    )
    assert status == 201

    ws = await websockets.connect(f"ws://localhost:{server.config.port}/starfish")
    try:
        await hello(ws, project="locked")
        await ws.send(
            json.dumps(
                {
                    "header": {
                        "id": "e1",
                        "resource": "pool",
                        "method": "enter",
                        "kind": "request",
                    },
                    "payload": {"pool": "adhoc", "create": True},
                }
            )
        )
        msg = json.loads(await ws.recv())
        assert msg["payload"]["error"]["code"] == "project.lockdown"
    finally:
        await ws.close()
