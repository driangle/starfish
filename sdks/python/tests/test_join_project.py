from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest

from starfish import StarfishClient, StarfishClientOptions


class FakeWebSocket:
    """In-memory WebSocket that auto-replies to ``hello`` (welcome) and ``join``,
    and simulates a declared ``auto`` policy: it acks a ``pool.enter`` and then
    immediately matches the client into a server-minted session (spec 7.9)."""

    def __init__(self) -> None:
        self.sent: list[dict[str, Any]] = []
        self._queue: asyncio.Queue[str] = asyncio.Queue()
        self.closed = False

    async def send(self, data: str) -> None:
        frame = json.loads(data)
        self.sent.append(frame)
        header = frame["header"]
        method = header["method"]
        reply_to = header["id"]

        if method == "hello":
            project = frame["payload"].get("project", "default")
            self._push(
                {
                    "header": {
                        "id": "welcome_1",
                        "resource": "client",
                        "method": "welcome",
                        "kind": "response",
                        "replyTo": reply_to,
                    },
                    "payload": {
                        "status": "ok",
                        "clientId": "me",
                        "resumeToken": "rt_1",
                        "project": project,
                        "heartbeatInterval": 15000,
                        "serverTime": 1000,
                    },
                }
            )
        elif method == "join":
            self._push(
                {
                    "header": {
                        "id": "join_resp_1",
                        "resource": "session",
                        "method": "join",
                        "kind": "response",
                        "replyTo": reply_to,
                        "session": header.get("session"),
                    },
                    "payload": {"status": "ok", "clients": [{"id": "me"}]},
                }
            )
        elif header["resource"] == "pool" and method == "enter":
            policy = frame["payload"].get("policy", "pool-1")
            self._push(
                {
                    "header": {
                        "id": "pool_resp_1",
                        "resource": "pool",
                        "method": "enter",
                        "kind": "response",
                        "replyTo": reply_to,
                    },
                    "payload": {"status": "ok", "pool": policy, "mode": "auto", "groupSize": 2},
                }
            )
            self._push(
                {
                    "header": {
                        "id": "pool_evt_1",
                        "resource": "pool",
                        "method": "matched",
                        "kind": "event",
                    },
                    "payload": {"pool": policy, "session": "dt-matched", "peers": [{"id": "me"}]},
                }
            )

    def _push(self, frame: dict[str, Any]) -> None:
        self._queue.put_nowait(json.dumps(frame))

    def __aiter__(self) -> FakeWebSocket:
        return self

    async def __anext__(self) -> str:
        return await self._queue.get()

    async def close(self, code: int = 1000, reason: str = "") -> None:
        self.closed = True


@pytest.mark.asyncio
async def test_join_project_connects_enters_policy_and_joins_matched_session():
    ws = FakeWebSocket()
    client = StarfishClient(
        StarfishClientOptions(server="ws://test", ws_factory=lambda _server: ws)
    )
    try:
        response = await client.join_project("studio-42", policy="duos")

        # The Project was declared on the (implicit) connect and echoed back.
        hello = next(f for f in ws.sent if f["header"]["method"] == "hello")
        assert hello["payload"]["project"] == "studio-42"
        assert client.project == "studio-42"

        # Landed in the server-minted session without an explicit join by the caller.
        assert response.header.session == "dt-matched"
        assert [c.id for c in client.clients.value] == ["me"]
    finally:
        await client.disconnect()


@pytest.mark.asyncio
async def test_join_project_without_policy_uses_default():
    ws = FakeWebSocket()
    client = StarfishClient(
        StarfishClientOptions(server="ws://test", ws_factory=lambda _server: ws)
    )
    try:
        await client.join_project("studio-42")

        enter = next(
            f
            for f in ws.sent
            if f["header"]["resource"] == "pool" and f["header"]["method"] == "enter"
        )
        # Policy-less join sends an empty payload — the server's default policy.
        assert enter["payload"] == {}
    finally:
        await client.disconnect()
