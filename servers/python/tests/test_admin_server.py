"""End-to-end control-plane tests over the real HTTP listener (§26)."""

import asyncio
import json

import pytest

from starfish_server.config import StarfishConfig
from starfish_server.server import StarfishServer

MGMT_KEY = "test-mgmt-key"


async def http_request(port, method, path, key=MGMT_KEY, body=None):
    reader, writer = await asyncio.open_connection("127.0.0.1", port)
    lines = [f"{method} {path} HTTP/1.1", "Host: 127.0.0.1", "Connection: close"]
    if key is not None:
        lines.append(f"Authorization: Bearer {key}")
    payload = b""
    if body is not None:
        payload = json.dumps(body).encode("utf-8")
        lines.append("Content-Type: application/json")
        lines.append(f"Content-Length: {len(payload)}")
    request = ("\r\n".join(lines) + "\r\n\r\n").encode("utf-8") + payload
    writer.write(request)
    await writer.drain()

    raw = await reader.read()
    writer.close()

    head, _, body_bytes = raw.partition(b"\r\n\r\n")
    status = int(head.split(b"\r\n")[0].split()[1])
    parsed = json.loads(body_bytes) if body_bytes else None
    return status, parsed


@pytest.fixture
async def admin_port():
    config = StarfishConfig(port=0, management_key=MGMT_KEY, management_port=0)
    server = StarfishServer(config)
    await server.start()
    yield server.admin_port
    await server.shutdown()


class TestAdminServer:
    async def test_rejects_missing_key(self, admin_port):
        status, _ = await http_request(admin_port, "GET", "/admin/projects", key=None)
        assert status == 401

    async def test_full_crud_lifecycle(self, admin_port):
        status, body = await http_request(
            admin_port,
            "POST",
            "/admin/projects",
            body={
                "id": "studio-42",
                "policies": [
                    {"name": "duos", "mode": "auto", "groupSize": 2, "default": True}
                ],
            },
        )
        assert status == 201 and body["id"] == "studio-42"

        status, body = await http_request(
            admin_port, "GET", "/admin/projects/studio-42"
        )
        assert status == 200 and body["id"] == "studio-42"

        status, body = await http_request(
            admin_port, "PATCH", "/admin/projects/studio-42", body={"lockdown": True}
        )
        assert status == 200 and body["lockdown"] is True

        status, _ = await http_request(
            admin_port, "DELETE", "/admin/projects/studio-42"
        )
        assert status == 204

        status, _ = await http_request(admin_port, "GET", "/admin/projects/studio-42")
        assert status == 404

    async def test_conflict(self, admin_port):
        await http_request(admin_port, "POST", "/admin/projects", body={"id": "dup"})
        status, _ = await http_request(
            admin_port, "POST", "/admin/projects", body={"id": "dup"}
        )
        assert status == 409


class TestControlPlaneDisabled:
    async def test_no_admin_port_without_management_key(self):
        config = StarfishConfig(port=0)
        server = StarfishServer(config)
        await server.start()
        try:
            assert server.admin_port is None
        finally:
            await server.shutdown()
