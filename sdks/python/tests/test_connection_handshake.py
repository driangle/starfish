from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest

from starfish.connection import Connection
from starfish.rtc_types import RTCOptions
from starfish.types import StarfishClientOptions


class FakeWebSocket:
    """Minimal async-iterable WebSocket that replies to a hello with a welcome."""

    def __init__(self, welcome_rtc: dict[str, Any] | None = None) -> None:
        self.sent: list[dict[str, Any]] = []
        self._queue: asyncio.Queue[str] = asyncio.Queue()
        self._welcome_rtc = welcome_rtc
        self.closed = False

    async def send(self, data: str) -> None:
        frame = json.loads(data)
        self.sent.append(frame)
        if frame["header"]["method"] == "hello":
            welcome_payload: dict[str, Any] = {
                "status": "ok",
                "clientId": "client_self",
                "resumeToken": "rt_1",
                "heartbeatInterval": 15000,
                "serverTime": 123,
            }
            if self._welcome_rtc is not None:
                welcome_payload["rtc"] = self._welcome_rtc
            # Echo the declared namespace, mirroring the real server (spec 3.5).
            namespace = frame["payload"].get("namespace")
            if namespace is not None:
                welcome_payload["namespace"] = namespace
            welcome = {
                "header": {
                    "id": "welcome_1",
                    "resource": "client",
                    "method": "welcome",
                    "kind": "response",
                    "replyTo": frame["header"]["id"],
                },
                "payload": welcome_payload,
            }
            await self._queue.put(json.dumps(welcome))

    def __aiter__(self) -> FakeWebSocket:
        return self

    async def __anext__(self) -> str:
        return await self._queue.get()

    async def close(self, code: int = 1000, reason: str = "") -> None:
        self.closed = True


async def do_handshake(
    *, rtc: RTCOptions | None, welcome_rtc: dict[str, Any] | None = None
) -> tuple[Connection, FakeWebSocket]:
    ws = FakeWebSocket(welcome_rtc=welcome_rtc)
    opts = StarfishClientOptions(
        server="ws://localhost:9999",
        ws_factory=lambda _server: ws,
        rtc=rtc,
    )
    conn = Connection(opts)
    await conn.connect()
    return conn, ws


def hello_payload(ws: FakeWebSocket) -> dict[str, Any]:
    hello = next(f for f in ws.sent if f["header"]["method"] == "hello")
    return hello["payload"]


@pytest.mark.asyncio
class TestHandshakeCapability:
    async def test_advertises_rtc_when_enabled(self):
        rtc = RTCOptions(factory=lambda **_: object())  # type: ignore[arg-type]
        conn, ws = await do_handshake(rtc=rtc)
        try:
            assert hello_payload(ws)["capabilities"] == {"rtc": True}
        finally:
            await conn.disconnect()

    async def test_advertises_no_rtc_when_disabled(self):
        conn, ws = await do_handshake(rtc=None)
        try:
            assert hello_payload(ws)["capabilities"] == {"rtc": False}
        finally:
            await conn.disconnect()

    async def test_resume_hello_includes_capabilities(self):
        rtc = RTCOptions(factory=lambda **_: object())  # type: ignore[arg-type]
        ws = FakeWebSocket()
        opts = StarfishClientOptions(
            server="ws://localhost:9999",
            ws_factory=lambda _server: ws,
            rtc=rtc,
        )
        conn = Connection(opts)
        conn.resume_token = "rt_existing"
        try:
            await conn.connect()
            payload = hello_payload(ws)
            assert payload["resumeToken"] == "rt_existing"
            assert payload["capabilities"] == {"rtc": True}
        finally:
            await conn.disconnect()

    async def test_consumes_welcome_ice_servers(self):
        ice = [{"urls": "stun:stun.l.google.com:19302"}]
        conn, _ws = await do_handshake(rtc=None, welcome_rtc={"iceServers": ice})
        try:
            assert conn.ice_servers == ice
        finally:
            await conn.disconnect()

    async def test_ice_servers_none_when_absent(self):
        conn, _ws = await do_handshake(rtc=None)
        try:
            assert conn.ice_servers is None
        finally:
            await conn.disconnect()


@pytest.mark.asyncio
class TestHandshakeNamespace:
    async def _connect(self, namespace: str | None) -> tuple[Connection, FakeWebSocket]:
        ws = FakeWebSocket()
        opts = StarfishClientOptions(
            server="ws://localhost:9999",
            ws_factory=lambda _server: ws,
            namespace=namespace,
        )
        conn = Connection(opts)
        await conn.connect()
        return conn, ws

    async def test_hello_includes_namespace_when_set(self):
        conn, ws = await self._connect("studio-42")
        try:
            assert hello_payload(ws)["namespace"] == "studio-42"
            assert conn.namespace == "studio-42"
        finally:
            await conn.disconnect()

    async def test_hello_omits_namespace_when_unset(self):
        conn, ws = await self._connect(None)
        try:
            assert "namespace" not in hello_payload(ws)
        finally:
            await conn.disconnect()
