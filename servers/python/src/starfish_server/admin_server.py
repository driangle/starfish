"""Minimal asyncio HTTP/1.1 server for the control plane (protocol spec §26).

The data plane rides the ``websockets`` server, whose handshake hook cannot read
HTTP request bodies. The control plane is a *separate, out-of-band* service by
design (§26), so it runs here as a small dedicated HTTP listener that parses
requests and delegates to ``admin_api.handle_admin_request``. It is started only
when a management key is configured.
"""

from __future__ import annotations

import asyncio
import json
from typing import Any

from .admin_api import AdminResponse, handle_admin_request
from .project_store import ProjectStore

_MAX_BODY = 1 << 20  # 1 MiB — Project configs are small.

_STATUS_TEXT = {
    200: "OK",
    201: "Created",
    204: "No Content",
    400: "Bad Request",
    401: "Unauthorized",
    404: "Not Found",
    405: "Method Not Allowed",
    409: "Conflict",
    500: "Internal Server Error",
}


class AdminServer:
    def __init__(self, store: ProjectStore, management_key: str, port: int) -> None:
        self._store = store
        self._management_key = management_key
        self._port = port
        self._server: asyncio.AbstractServer | None = None

    async def start(self) -> None:
        self._server = await asyncio.start_server(
            self._handle, host="0.0.0.0", port=self._port
        )

    @property
    def port(self) -> int:
        """The bound TCP port (resolved once ``start`` has run; useful with
        ``port=0`` for tests)."""
        if self._server is None:
            return self._port
        return self._server.sockets[0].getsockname()[1]

    async def shutdown(self) -> None:
        if self._server is not None:
            self._server.close()
            await self._server.wait_closed()
            self._server = None

    async def _handle(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        try:
            response = await self._route(reader)
        except Exception:
            response = AdminResponse(500, {"error": "internal_error"})
        try:
            writer.write(_serialize(response))
            await writer.drain()
        except Exception:
            pass
        finally:
            writer.close()

    async def _route(self, reader: asyncio.StreamReader) -> AdminResponse:
        request_line = await reader.readline()
        if not request_line:
            return AdminResponse(400, {"error": "invalid_request"})

        parts = request_line.decode("latin-1").split()
        if len(parts) < 2:
            return AdminResponse(400, {"error": "invalid_request"})
        method, raw_path = parts[0], parts[1]
        path = raw_path.split("?", 1)[0]

        headers = await _read_headers(reader)
        body = await _read_body(reader, headers)
        if body is _INVALID:
            return AdminResponse(400, {"error": "invalid_json"})

        return handle_admin_request(
            self._store,
            self._management_key,
            method,
            path,
            headers.get("authorization"),
            body,
        )


# Sentinel distinguishing "no body" (None) from "body present but unparseable".
_INVALID = object()


async def _read_headers(reader: asyncio.StreamReader) -> dict[str, str]:
    headers: dict[str, str] = {}
    while True:
        line = await reader.readline()
        if not line or line in (b"\r\n", b"\n"):
            break
        decoded = line.decode("latin-1").rstrip("\r\n")
        if ":" not in decoded:
            continue
        name, value = decoded.split(":", 1)
        headers[name.strip().lower()] = value.strip()
    return headers


async def _read_body(reader: asyncio.StreamReader, headers: dict[str, str]) -> Any:
    length = int(headers.get("content-length", "0") or "0")
    if length <= 0:
        return None
    if length > _MAX_BODY:
        return _INVALID
    raw = await reader.readexactly(length)
    text = raw.decode("utf-8", errors="replace")
    if text == "":
        return None
    try:
        return json.loads(text)
    except (json.JSONDecodeError, ValueError):
        return _INVALID


def _serialize(response: AdminResponse) -> bytes:
    reason = _STATUS_TEXT.get(response.status, "OK")
    if response.body is None:
        head = f"HTTP/1.1 {response.status} {reason}\r\nContent-Length: 0\r\n\r\n"
        return head.encode("utf-8")
    data = json.dumps(response.body).encode("utf-8")
    head = (
        f"HTTP/1.1 {response.status} {reason}\r\n"
        "Content-Type: application/json\r\n"
        f"Content-Length: {len(data)}\r\n\r\n"
    )
    return head.encode("utf-8") + data
