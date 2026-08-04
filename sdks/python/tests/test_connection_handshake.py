from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest

from starfish.connection import Connection
from starfish.pending import StarfishRequestError
from starfish.rtc_types import RTCOptions
from starfish.types import AuthOptions, StarfishClientOptions


class FakeWebSocket:
    """Minimal async-iterable WebSocket that replies to a hello with a welcome."""

    def __init__(
        self,
        welcome_rtc: dict[str, Any] | None = None,
        *,
        deny_project: str | None = None,
    ) -> None:
        self.sent: list[dict[str, Any]] = []
        self._queue: asyncio.Queue[str] = asyncio.Queue()
        self._welcome_rtc = welcome_rtc
        self._deny_project = deny_project
        self.closed = False

    async def send(self, data: str) -> None:
        frame = json.loads(data)
        self.sent.append(frame)
        if frame["header"]["method"] == "hello":
            requested_project = frame["payload"].get("project")
            if self._deny_project is not None and requested_project == self._deny_project:
                error = {
                    "header": {
                        "id": "welcome_1",
                        "resource": "client",
                        "method": "welcome",
                        "kind": "response",
                        "replyTo": frame["header"]["id"],
                    },
                    "payload": {
                        "status": "error",
                        "error": {
                            "code": "project.forbidden",
                            "message": "Requested Project not granted.",
                        },
                    },
                }
                await self._queue.put(json.dumps(error))
                return
            welcome_payload: dict[str, Any] = {
                "status": "ok",
                "clientId": "client_self",
                "resumeToken": "rt_1",
                "heartbeatInterval": 15000,
                "serverTime": 123,
            }
            if self._welcome_rtc is not None:
                welcome_payload["rtc"] = self._welcome_rtc
            # Echo the declared project, mirroring the real server (spec 3.5).
            if requested_project is not None:
                welcome_payload["project"] = requested_project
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
class TestHandshakeProject:
    async def _connect(self, project: str | None) -> tuple[Connection, FakeWebSocket]:
        ws = FakeWebSocket()
        opts = StarfishClientOptions(
            server="ws://localhost:9999",
            ws_factory=lambda _server: ws,
            project=project,
        )
        conn = Connection(opts)
        await conn.connect()
        return conn, ws

    async def test_hello_includes_project_when_set(self):
        conn, ws = await self._connect("studio-42")
        try:
            assert hello_payload(ws)["project"] == "studio-42"
            assert conn.project == "studio-42"
        finally:
            await conn.disconnect()

    async def test_hello_omits_project_when_unset(self):
        conn, ws = await self._connect(None)
        try:
            assert "project" not in hello_payload(ws)
        finally:
            await conn.disconnect()

    async def test_set_project_before_connect_declares_it(self):
        ws = FakeWebSocket()
        opts = StarfishClientOptions(
            server="ws://localhost:9999",
            ws_factory=lambda _server: ws,
        )
        conn = Connection(opts)
        conn.set_project("studio-42")
        try:
            await conn.connect()
            assert hello_payload(ws)["project"] == "studio-42"
            assert conn.project == "studio-42"
        finally:
            await conn.disconnect()

    async def test_handshake_rejects_when_project_denied(self):
        ws = FakeWebSocket(deny_project="secret")
        opts = StarfishClientOptions(
            server="ws://localhost:9999",
            ws_factory=lambda _server: ws,
            project="secret",
        )
        conn = Connection(opts)
        with pytest.raises(StarfishRequestError) as exc_info:
            await conn.connect()
        assert exc_info.value.code == "project.forbidden"


class AuthFakeWebSocket:
    """Fake WebSocket mimicking an auth-required server (spec §3.4).

    Rejects a hello whose ``auth`` is missing/``none`` with ``auth.required``
    and a non-matching token with ``auth.failed``; otherwise welcomes.
    """

    def __init__(self, expected_token: str) -> None:
        self.sent: list[dict[str, Any]] = []
        self._queue: asyncio.Queue[str] = asyncio.Queue()
        self._expected = expected_token
        self.closed = False

    async def send(self, data: str) -> None:
        frame = json.loads(data)
        self.sent.append(frame)
        if frame["header"]["method"] != "hello":
            return
        reply_to = frame["header"]["id"]
        auth = frame["payload"].get("auth") or {}
        if auth.get("type") in (None, "none"):
            await self._reject(reply_to, "auth.required")
        elif auth.get("token") != self._expected:
            await self._reject(reply_to, "auth.failed")
        else:
            await self._welcome(reply_to)

    async def _reject(self, reply_to: str, code: str) -> None:
        await self._emit(
            reply_to,
            {"status": "error", "error": {"code": code, "message": code}},
        )

    async def _welcome(self, reply_to: str) -> None:
        await self._emit(
            reply_to,
            {
                "status": "ok",
                "clientId": "client_self",
                "resumeToken": "rt_1",
                "heartbeatInterval": 15000,
                "serverTime": 123,
                "auth": {"required": True},
            },
        )

    async def _emit(self, reply_to: str, payload: dict[str, Any]) -> None:
        frame = {
            "header": {
                "id": "welcome_1",
                "resource": "client",
                "method": "welcome",
                "kind": "response",
                "replyTo": reply_to,
            },
            "payload": payload,
        }
        await self._queue.put(json.dumps(frame))

    def __aiter__(self) -> AuthFakeWebSocket:
        return self

    async def __anext__(self) -> str:
        return await self._queue.get()

    async def close(self, code: int = 1000, reason: str = "") -> None:
        self.closed = True


@pytest.mark.asyncio
class TestHandshakeAuth:
    def _connection(self, ws: AuthFakeWebSocket, auth: AuthOptions | None) -> Connection:
        opts = StarfishClientOptions(
            server="ws://localhost:9999",
            ws_factory=lambda _server: ws,
            auth=auth,
        )
        return Connection(opts)

    async def test_hello_sends_auth_envelope_when_configured(self):
        ws = AuthFakeWebSocket(expected_token="s3cret")
        conn = self._connection(ws, AuthOptions(type="token", token="s3cret"))
        try:
            await conn.connect()
            assert hello_payload(ws)["auth"] == {"type": "token", "token": "s3cret"}
        finally:
            await conn.disconnect()

    async def test_hello_sends_none_when_unconfigured(self):
        # Backwards compatibility: no credentials still advertises the scheme.
        ws = FakeWebSocket()
        conn = StarfishClientOptions(
            server="ws://localhost:9999",
            ws_factory=lambda _server: ws,
        )
        connection = Connection(conn)
        try:
            await connection.connect()
            assert hello_payload(ws)["auth"] == {"type": "none"}
        finally:
            await connection.disconnect()

    async def test_valid_token_connects(self):
        ws = AuthFakeWebSocket(expected_token="s3cret")
        conn = self._connection(ws, AuthOptions(type="token", token="s3cret"))
        try:
            await conn.connect()
            assert conn.client_id == "client_self"
        finally:
            await conn.disconnect()

    async def test_missing_token_raises_auth_required(self):
        ws = AuthFakeWebSocket(expected_token="s3cret")
        conn = self._connection(ws, None)
        with pytest.raises(StarfishRequestError) as exc_info:
            await conn.connect()
        assert exc_info.value.code == "auth.required"

    async def test_wrong_token_raises_auth_failed(self):
        ws = AuthFakeWebSocket(expected_token="s3cret")
        conn = self._connection(ws, AuthOptions(type="token", token="nope"))
        with pytest.raises(StarfishRequestError) as exc_info:
            await conn.connect()
        assert exc_info.value.code == "auth.failed"
