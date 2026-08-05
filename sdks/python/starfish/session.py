from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

from .connection import Connection
from .emitter import Observable
from .id import next_id
from .types import StarfishFrame, StarfishHeader

# Shared-state snapshot mode requested on join (§6.5). "none" (default) omits the
# state snapshot; "manifest" returns {key, version} per session-scoped key;
# "values" returns the full current state inline.
SnapshotStateMode = Literal["none", "manifest", "values"]


@dataclass
class SnapshotOptions:
    """Requests an opt-in join-time state snapshot (§6.5)."""

    # Selects the shared-state snapshot mode. Peer presence is always returned on
    # the client list regardless.
    state: SnapshotStateMode = "none"


@dataclass
class JoinSnapshotEntry:
    """One session-scoped key in the join snapshot (§6.5)."""

    key: str
    version: int
    # The current value. Present only for a "values" snapshot; None for a
    # manifest entry, or for a "values" entry the server capped down to a
    # manifest entry (§6.5), which the client must fetch explicitly via get().
    value: Any = None


@dataclass
class JoinSnapshot:
    """The join response's shared-state snapshot, present only when requested (§6.5)."""

    state: list[JoinSnapshotEntry] = field(default_factory=list)


def _client_info_from_dict(c: dict[str, Any]) -> ClientInfo:
    """Build a ClientInfo from a client entry in a session payload, including the
    peer's current presence when present (§6.5)."""
    return ClientInfo(
        id=c["id"],
        name=c.get("name"),
        role=c.get("role"),
        meta=c.get("meta", {}),
        presence=c.get("presence"),
    )


def parse_join_snapshot(payload: dict[str, Any] | None) -> JoinSnapshot | None:
    """Extract the typed shared-state snapshot from a join response payload (§6.5).

    Returns ``None`` when the response carries no snapshot.
    """
    snap = (payload or {}).get("snapshot")
    if not isinstance(snap, dict):
        return None
    entries = [
        JoinSnapshotEntry(key=e["key"], version=e["version"], value=e.get("value"))
        for e in snap.get("state", [])
        if isinstance(e, dict)
    ]
    return JoinSnapshot(state=entries)


@dataclass
class JoinOptions:
    name: str | None = None
    role: str | None = None
    meta: dict[str, Any] | None = None
    # Send create only when set. An omitted create is not-create server-side
    # (spec 6.2); the SDK MUST NOT default it to true.
    create: bool | None = None
    # Instantiation discriminator for the session name (spec 6.1). Lets a stable
    # session name be reused for distinct rooms over time. None means the
    # "default" instance.
    instance: str | None = None
    # Opt-in join-time state snapshot (§6.5). None omits it (no state snapshot);
    # peer presence comes back on the client list either way.
    snapshot: SnapshotOptions | None = None


@dataclass
class ClientInfo:
    id: str
    name: str | None = None
    role: str | None = None
    meta: dict[str, Any] = field(default_factory=dict)
    # The peer's current presence (§11), when it has set any. Populated from the
    # join response for presence sync-on-join (§6.5). None for a peer that has
    # not set presence.
    presence: Any = None


class Session:
    def __init__(self, connection: Connection) -> None:
        self._connection = connection
        self._session: str | None = None
        self._clients: dict[str, ClientInfo] = {}

        self.clients: Observable[list[ClientInfo]] = Observable([])
        self.peers: Observable[list[ClientInfo]] = Observable([])

    @property
    def current(self) -> str | None:
        return self._session

    @property
    def client_id(self) -> str | None:
        return self._connection.client_id

    async def join(self, session: str, options: JoinOptions | None = None) -> StarfishFrame:
        opts = options or JoinOptions()
        payload: dict[str, Any] = {
            "name": opts.name or self._connection.client_id or "client",
            "role": opts.role or "default",
            "meta": opts.meta or {},
        }
        # Send create only when the caller sets it. An omitted create is
        # not-create server-side (spec 6.2); the SDK MUST NOT default it to true.
        if opts.create is not None:
            payload["create"] = opts.create
        # Send instance only when set; the server defaults a missing instance to
        # "default" (spec 6.1).
        if opts.instance is not None:
            payload["instance"] = opts.instance
        # Send snapshot only when the caller opts in; an omitted snapshot means
        # no state snapshot (§6.5, server default "none").
        if opts.snapshot is not None:
            payload["snapshot"] = {"state": opts.snapshot.state or "none"}
        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("join"),
                resource="session",
                method="join",
                kind="request",
                session=session,
            ),
            payload=payload,
        )

        response = await self._connection.send_and_wait(frame)
        self._session = session

        clients: list[dict[str, Any]] = (response.payload or {}).get("clients", [])
        self._clients.clear()
        for c in clients:
            info = _client_info_from_dict(c)
            self._clients[info.id] = info
        self._update_observables()

        return response

    async def leave(self) -> None:
        if not self._session:
            return

        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("leave"),
                resource="session",
                method="leave",
                kind="request",
                session=self._session,
            ),
        )

        await self._connection.send(frame)
        self._session = None
        self._clients.clear()
        self._update_observables()

    def handle_frame(self, frame: StarfishFrame) -> None:
        if not self._session or frame.header.session != self._session:
            return

        if frame.header.resource != "session" or frame.header.kind != "event":
            return

        if frame.header.method == "connected":
            client_data = (frame.payload or {}).get("client")
            if client_data:
                info = _client_info_from_dict(client_data)
                self._clients[info.id] = info
                self._update_observables()

        elif frame.header.method == "disconnected":
            client_id = (frame.payload or {}).get("clientId")
            if client_id and client_id in self._clients:
                del self._clients[client_id]
                self._update_observables()

    def _update_observables(self) -> None:
        all_clients = list(self._clients.values())
        self.clients.set(all_clients)
        self.peers.set([c for c in all_clients if c.id != self.client_id])
