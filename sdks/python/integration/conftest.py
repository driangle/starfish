"""Shared fixtures for Python SDK integration tests."""

from __future__ import annotations

import asyncio
import json
import os
import random
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

import pytest

from starfish import (
    AuthOptions,
    ClientIdentity,
    ReconnectOptions,
    RTCOptions,
    StarfishClient,
    StarfishClientOptions,
)

SERVER_URL = os.environ.get("STARFISH_SERVER_URL", "ws://localhost:8080/starfish")

# Management key for the control-plane API (spec 26.2). The SDK integration
# runner sets it when it starts the TypeScript server with ``--mgmt-key``. When
# unset the control plane is not exposed (e.g. the Go/Python servers, or a bare
# server), so policy-provisioning tests skip -- see ``has_control_plane``.
MGMT_KEY = os.environ.get("STARFISH_MGMT_KEY")

# True when the server exposes the control-plane API for provisioning Projects.
has_control_plane = bool(MGMT_KEY)

_counter = 0
_worker_id = f"{random.randint(0, 999999):06x}"


def unique_session() -> str:
    global _counter
    _counter += 1
    return f"py-sdk-test-{_worker_id}-{int(time.time() * 1000)}-{_counter}"


def unique_project() -> str:
    global _counter
    _counter += 1
    return f"py-proj-{_worker_id}-{int(time.time() * 1000)}-{_counter}"


def _admin_base_url() -> str:
    """The control-plane HTTP base URL derived from the data-plane WebSocket URL."""
    parsed = urllib.parse.urlparse(SERVER_URL)
    scheme = "https" if parsed.scheme == "wss" else "http"
    return f"{scheme}://{parsed.netloc}"


def provision_project(project_id: str, policies: list[dict[str, Any]]) -> bool:
    """Provision a declared Project with matchmaking policies via the control-plane
    admin API (spec 26). Requires the server to expose the control plane (see
    ``has_control_plane``). Returns True on success (HTTP 201), False otherwise so
    callers can skip gracefully. Blocking; run it via ``asyncio.to_thread``."""
    if not MGMT_KEY:
        return False
    body = json.dumps({"id": project_id, "policies": policies}).encode()
    request = urllib.request.Request(
        f"{_admin_base_url()}/admin/projects",
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {MGMT_KEY}",
        },
    )
    try:
        with urllib.request.urlopen(request) as response:
            return response.status == 201
    except urllib.error.HTTPError:
        return False


def create_client(
    name: str = "sdk-test", *, project: str | None = None, rtc: bool = False
) -> StarfishClient:
    return StarfishClient(
        StarfishClientOptions(
            server=SERVER_URL,
            project=project,
            client=ClientIdentity(name=name, role="test"),
            auth=AuthOptions(type="none"),
            reconnect=ReconnectOptions(enabled=False),
            rtc=RTCOptions() if rtc else None,
        )
    )


@pytest.fixture
def session_id():
    return unique_session()


@pytest.fixture
async def clients():
    """Track clients for automatic cleanup."""
    tracked: list[StarfishClient] = []

    yield tracked

    await asyncio.gather(*[c.disconnect() for c in tracked], return_exceptions=True)
