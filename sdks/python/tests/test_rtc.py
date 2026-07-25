from __future__ import annotations

import asyncio

import pytest

from starfish.rtc import RTC
from starfish.rtc_types import RTCOptions

from .rtc_helpers import FakeConnection, FakeSession, incoming, make_factory


def make_rtc(session_current: str | None = "show-abc", ice_servers=None):
    factory, created = make_factory()
    conn = FakeConnection(ice_servers=ice_servers)
    session = FakeSession(session_current)
    rtc = RTC(conn, session, RTCOptions(factory=factory))  # type: ignore[arg-type]
    return rtc, conn, session, created


class TestConnect:
    @pytest.mark.asyncio
    async def test_connect_creates_initiator_and_channels(self):
        rtc, conn, _session, created = make_rtc()
        await rtc.connect("peer-b")

        assert rtc.has_peer("peer-b")
        entry = rtc._peers["peer-b"]
        assert entry.is_initiator is True
        assert entry.neg.polite is False

        pc = created[0]
        assert set(pc.data_channels) == {"starfish.control", "starfish.stream", "starfish.state"}
        assert set(entry.channels) == {"starfish.control", "starfish.stream", "starfish.state"}
        # Stream channel carries the spec's unreliable config.
        assert pc.data_channels["starfish.stream"].opts == {"ordered": False, "maxRetransmits": 0}

    @pytest.mark.asyncio
    async def test_connect_sends_connect_then_offer(self):
        rtc, conn, _session, _created = make_rtc()
        await rtc.connect("peer-b")

        methods = [(f.header.method, f.header.kind) for f in conn.sent]
        assert methods == [("connect", "request"), ("offer", "event")]
        assert conn.sent[0].payload == {"channels": ["control", "stream", "state"]}
        assert conn.sent[1].payload == {"sdp": "mock-offer-sdp"}
        for f in conn.sent:
            assert f.header.to == "peer-b"

    @pytest.mark.asyncio
    async def test_connect_custom_channels(self):
        rtc, _conn, _session, created = make_rtc()
        await rtc.connect("peer-b", ["control"])
        assert set(created[0].data_channels) == {"starfish.control"}

    @pytest.mark.asyncio
    async def test_connect_requires_session(self):
        rtc, _conn, _session, _created = make_rtc(session_current=None)
        with pytest.raises(RuntimeError, match="Not in a session"):
            await rtc.connect("peer-b")

    @pytest.mark.asyncio
    async def test_connect_updates_observable(self):
        rtc, _conn, _session, _created = make_rtc()
        await rtc.connect("peer-b")
        infos = rtc.rtc_peers.value
        assert len(infos) == 1
        assert infos[0].peer_id == "peer-b"
        assert infos[0].state == "connecting"


class TestDisconnect:
    @pytest.mark.asyncio
    async def test_disconnect_closes_and_notifies(self):
        rtc, conn, _session, created = make_rtc()
        await rtc.connect("peer-b")
        conn.sent.clear()

        await rtc.disconnect("peer-b")

        assert not rtc.has_peer("peer-b")
        assert created[0].closed is True
        assert len(conn.sent) == 1
        assert conn.sent[0].header.method == "disconnected"
        assert conn.sent[0].payload == {"reason": "local_close"}

    @pytest.mark.asyncio
    async def test_disconnect_unknown_peer_is_noop(self):
        rtc, conn, _session, _created = make_rtc()
        await rtc.disconnect("ghost")
        assert conn.sent == []

    @pytest.mark.asyncio
    async def test_close_all(self):
        rtc, _conn, _session, created = make_rtc()
        await rtc.connect("peer-a")
        await rtc.connect("peer-b")

        rtc.close_all()

        assert rtc._peers == {}
        assert all(pc.closed for pc in created)
        assert rtc.rtc_peers.value == []


class TestSend:
    @pytest.mark.asyncio
    async def test_send_over_open_channel(self):
        rtc, _conn, _session, created = make_rtc()
        await rtc.connect("peer-b")

        rtc.send("peer-b", "starfish.control", {"cue": "go"})

        dc = created[0].data_channels["starfish.control"]
        assert len(dc.sent) == 1
        assert '"cue"' in dc.sent[0]

    @pytest.mark.asyncio
    async def test_send_no_peer_raises(self):
        rtc, _conn, _session, _created = make_rtc()
        with pytest.raises(RuntimeError, match="No RTC connection"):
            rtc.send("ghost", "starfish.control", {})

    @pytest.mark.asyncio
    async def test_send_channel_not_open_raises(self):
        rtc, _conn, _session, created = make_rtc()
        await rtc.connect("peer-b")
        created[0].data_channels["starfish.control"].ready_state = "connecting"
        with pytest.raises(RuntimeError, match="not open"):
            rtc.send("peer-b", "starfish.control", {})

    @pytest.mark.asyncio
    async def test_send_enforces_size_limit(self):
        rtc, _conn, _session, _created = make_rtc()
        await rtc.connect("peer-b")
        big = {"blob": "x" * 20000}  # exceeds the 16 KiB stream limit
        with pytest.raises(ValueError, match="size limit"):
            rtc.send("peer-b", "starfish.stream", big)


class TestAccessorsAndDispatch:
    @pytest.mark.asyncio
    async def test_peer_state_accessors(self):
        rtc, _conn, _session, created = make_rtc()
        await rtc.connect("peer-b")

        assert rtc.get_peer_state("peer-b") == "connecting"
        assert rtc.is_peer_connected("peer-b") is False
        assert rtc.get_connected_peer_ids() == []
        assert rtc.get_peer_connection("peer-b") is created[0]

        await created[0].trigger_connection_state("connected")

        assert rtc.get_peer_state("peer-b") == "connected"
        assert rtc.is_peer_connected("peer-b") is True
        assert rtc.get_connected_peer_ids() == ["peer-b"]

    @pytest.mark.asyncio
    async def test_unknown_peer_accessors(self):
        rtc, _conn, _session, _created = make_rtc()
        assert rtc.get_peer_state("ghost") is None
        assert rtc.has_peer("ghost") is False
        assert rtc.get_peer_connection("ghost") is None

    @pytest.mark.asyncio
    async def test_handle_frame_dispatches_to_signaling(self):
        rtc, _conn, _session, _created = make_rtc()
        rtc.handle_frame(incoming("connect", "peer-b", {"channels": ["control"]}))
        await asyncio.sleep(0)
        await asyncio.sleep(0)
        assert rtc.has_peer("peer-b")
        assert rtc._peers["peer-b"].is_initiator is False
