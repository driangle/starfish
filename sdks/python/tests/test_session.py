from __future__ import annotations

from unittest.mock import AsyncMock

import pytest

from starfish.connection import Connection
from starfish.session import JoinOptions, Session, SnapshotOptions, parse_join_snapshot
from starfish.types import StarfishClientOptions, StarfishFrame, StarfishHeader


def make_connection() -> Connection:
    opts = StarfishClientOptions(server="ws://localhost:8080")
    conn = Connection(opts)
    conn.client_id = "me-123"
    conn.send = AsyncMock()
    conn.send_and_wait = AsyncMock()
    return conn


class TestSession:
    @pytest.mark.asyncio
    async def test_join_sets_current_session(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="session",
                method="join",
                kind="response",
                session="room-1",
            ),
            payload={"status": "ok", "clients": []},
        )

        session = Session(conn)
        await session.join("room-1")

        assert session.current == "room-1"

    @pytest.mark.asyncio
    async def test_join_populates_clients(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="session",
                method="join",
                kind="response",
                session="room-1",
            ),
            payload={
                "status": "ok",
                "clients": [
                    {"id": "me-123", "name": "me", "role": "default", "meta": {}},
                    {"id": "peer-1", "name": "peer", "role": "viewer", "meta": {}},
                ],
            },
        )

        session = Session(conn)
        await session.join("room-1")

        assert len(session.clients.value) == 2
        assert len(session.peers.value) == 1
        assert session.peers.value[0].id == "peer-1"

    @pytest.mark.asyncio
    async def test_join_sends_correct_frame(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(id="resp_1", resource="session", method="join", kind="response"),
            payload={"status": "ok", "clients": []},
        )

        session = Session(conn)
        await session.join("room-1", JoinOptions(name="alice", role="admin"))

        sent_frame = conn.send_and_wait.call_args[0][0]
        assert sent_frame.header.resource == "session"
        assert sent_frame.header.method == "join"
        assert sent_frame.header.kind == "request"
        assert sent_frame.header.session == "room-1"
        assert sent_frame.payload["name"] == "alice"
        assert sent_frame.payload["role"] == "admin"

    @pytest.mark.asyncio
    async def test_join_includes_instance_when_set(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(id="resp_1", resource="session", method="join", kind="response"),
            payload={"status": "ok", "clients": []},
        )

        session = Session(conn)
        await session.join("show", JoinOptions(instance="2026-07-27-evening"))

        sent_frame = conn.send_and_wait.call_args[0][0]
        assert sent_frame.payload["instance"] == "2026-07-27-evening"

    @pytest.mark.asyncio
    async def test_join_omits_instance_when_unset(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(id="resp_1", resource="session", method="join", kind="response"),
            payload={"status": "ok", "clients": []},
        )

        session = Session(conn)
        await session.join("room-1")

        sent_frame = conn.send_and_wait.call_args[0][0]
        assert "instance" not in sent_frame.payload

    @pytest.mark.asyncio
    async def test_join_includes_snapshot_when_set(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(id="resp_1", resource="session", method="join", kind="response"),
            payload={"status": "ok", "clients": []},
        )

        session = Session(conn)
        await session.join("show", JoinOptions(snapshot=SnapshotOptions(state="values")))

        sent_frame = conn.send_and_wait.call_args[0][0]
        assert sent_frame.payload["snapshot"] == {"state": "values"}

    @pytest.mark.asyncio
    async def test_join_omits_snapshot_when_unset(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(id="resp_1", resource="session", method="join", kind="response"),
            payload={"status": "ok", "clients": []},
        )

        session = Session(conn)
        await session.join("room-1")

        sent_frame = conn.send_and_wait.call_args[0][0]
        assert "snapshot" not in sent_frame.payload

    @pytest.mark.asyncio
    async def test_join_surfaces_peer_presence_on_client_list(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(id="resp_1", resource="session", method="join", kind="response"),
            payload={
                "status": "ok",
                "clients": [
                    {"id": "me-123", "name": "me", "role": "default"},
                    {"id": "camera", "role": "sensor", "presence": {"x": 0.4, "y": 0.8}},
                ],
            },
        )

        session = Session(conn)
        await session.join("room-1")

        camera = next(c for c in session.clients.value if c.id == "camera")
        assert camera.presence == {"x": 0.4, "y": 0.8}

    @pytest.mark.asyncio
    async def test_join_omits_create_when_unset(self):
        # A bare join omits create (spec 6.2): the server treats a missing
        # create as false, so join is join-only unless the caller opts in.
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(id="resp_1", resource="session", method="join", kind="response"),
            payload={"status": "ok", "clients": []},
        )

        session = Session(conn)
        await session.join("room-1")

        sent_frame = conn.send_and_wait.call_args[0][0]
        assert "create" not in sent_frame.payload

    @pytest.mark.asyncio
    async def test_join_sends_create_when_set(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(id="resp_1", resource="session", method="join", kind="response"),
            payload={"status": "ok", "clients": []},
        )

        session = Session(conn)
        await session.join("room-1", JoinOptions(create=True))

        sent_frame = conn.send_and_wait.call_args[0][0]
        assert sent_frame.payload["create"] is True

    @pytest.mark.asyncio
    async def test_leave_clears_session(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(id="resp_1", resource="session", method="join", kind="response"),
            payload={"status": "ok", "clients": []},
        )

        session = Session(conn)
        await session.join("room-1")
        await session.leave()

        assert session.current is None
        assert session.clients.value == []

    @pytest.mark.asyncio
    async def test_leave_noop_when_not_in_session(self):
        conn = make_connection()
        session = Session(conn)
        await session.leave()  # Should not raise
        conn.send.assert_not_called()

    @pytest.mark.asyncio
    async def test_handle_client_connected(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="session",
                method="join",
                kind="response",
                session="room-1",
            ),
            payload={"status": "ok", "clients": []},
        )

        session = Session(conn)
        await session.join("room-1")

        session.handle_frame(
            StarfishFrame(
                header=StarfishHeader(
                    id="evt_1",
                    resource="session",
                    method="connected",
                    kind="event",
                    session="room-1",
                ),
                payload={"client": {"id": "new-peer", "name": "bob", "role": "viewer", "meta": {}}},
            )
        )

        assert len(session.clients.value) == 1
        assert session.clients.value[0].id == "new-peer"

    @pytest.mark.asyncio
    async def test_handle_client_disconnected(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="session",
                method="join",
                kind="response",
                session="room-1",
            ),
            payload={
                "status": "ok",
                "clients": [{"id": "peer-1", "name": "bob", "role": "default", "meta": {}}],
            },
        )

        session = Session(conn)
        await session.join("room-1")
        assert len(session.clients.value) == 1

        session.handle_frame(
            StarfishFrame(
                header=StarfishHeader(
                    id="evt_2",
                    resource="session",
                    method="disconnected",
                    kind="event",
                    session="room-1",
                ),
                payload={"clientId": "peer-1"},
            )
        )

        assert len(session.clients.value) == 0

    @pytest.mark.asyncio
    async def test_ignores_frames_from_other_sessions(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="session",
                method="join",
                kind="response",
                session="room-1",
            ),
            payload={"status": "ok", "clients": []},
        )

        session = Session(conn)
        await session.join("room-1")

        session.handle_frame(
            StarfishFrame(
                header=StarfishHeader(
                    id="evt_1",
                    resource="session",
                    method="connected",
                    kind="event",
                    session="other-room",
                ),
                payload={"client": {"id": "x", "name": "x", "role": "x", "meta": {}}},
            )
        )

        assert len(session.clients.value) == 0


class TestParseJoinSnapshot:
    def test_returns_none_when_absent(self):
        assert parse_join_snapshot({"clients": []}) is None
        assert parse_join_snapshot(None) is None

    def test_parses_values_snapshot(self):
        snap = parse_join_snapshot(
            {
                "snapshot": {
                    "state": [
                        {"key": "score", "version": 3, "value": {"home": 1}},
                        {"key": "scene", "version": 1},
                    ]
                }
            }
        )
        assert snap is not None
        assert len(snap.state) == 2
        assert snap.state[0].key == "score"
        assert snap.state[0].version == 3
        assert snap.state[0].value == {"home": 1}
        # A manifest-style entry (no value) leaves value None for explicit fetch.
        assert snap.state[1].value is None
