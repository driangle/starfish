from __future__ import annotations

import json

import pytest

from starfish.emitter import EventStream
from starfish.limits import MAX_RTC_STREAM_SIZE
from starfish.rtc_peer_connection import (
    CHANNEL_CONFIGS,
    CHANNEL_SIZE_LIMITS,
    create_peer_connection,
    setup_data_channel,
)
from starfish.rtc_types import PeerEntry, RTCOptions, new_negotiation_state
from starfish.types import StarfishFrame, StarfishHeader, frame_to_dict

from .rtc_helpers import (
    FakeConnection,
    FakeDataChannel,
    FakePeerConnection,
    FakeSession,
    make_factory,
)


def make_entry(pc: FakePeerConnection, channels: dict | None = None) -> PeerEntry:
    return PeerEntry(
        pc=pc,
        requested_channels=[],
        state="connecting",
        is_initiator=False,
        neg=new_negotiation_state(False),
        channels=channels or {},
    )


class TestChannelConfig:
    def test_control_config(self):
        assert CHANNEL_CONFIGS["control"] == {
            "label": "starfish.control",
            "opts": {"ordered": True},
        }

    def test_stream_config(self):
        assert CHANNEL_CONFIGS["stream"] == {
            "label": "starfish.stream",
            "opts": {"ordered": False, "maxRetransmits": 0},
        }

    def test_state_config(self):
        assert CHANNEL_CONFIGS["state"] == {"label": "starfish.state", "opts": {"ordered": True}}

    def test_size_limits(self):
        assert CHANNEL_SIZE_LIMITS["starfish.control"] == 65536
        assert CHANNEL_SIZE_LIMITS["starfish.stream"] == 16384
        assert CHANNEL_SIZE_LIMITS["starfish.state"] == 65536


class TestCreatePeerConnection:
    def _create(self, *, peers, conn, session):
        factory, created = make_factory()
        pc = create_peer_connection(
            peer_id="p",
            connection=conn,
            session=session,
            rtc_options=RTCOptions(factory=factory),
            peers=peers,
            update_peers=lambda: None,
        )
        return pc, created

    def test_returns_pc_and_wires_handler(self):
        peers: dict = {}
        pc, created = self._create(peers=peers, conn=FakeConnection(), session=FakeSession())
        assert pc is created[0]
        assert pc.on_connection_state_change is not None

    def test_uses_welcome_ice_servers(self):
        ice = [{"urls": "stun:example:3478"}]
        peers: dict = {}
        pc, created = self._create(
            peers=peers, conn=FakeConnection(ice_servers=ice), session=FakeSession()
        )
        assert created[0].ice_servers == ice

    @pytest.mark.asyncio
    async def test_connected_marks_and_emits(self):
        peers: dict = {}
        conn = FakeConnection()
        pc, _created = self._create(peers=peers, conn=conn, session=FakeSession("show-abc"))
        peers["p"] = make_entry(pc)

        await pc.trigger_connection_state("connected")

        assert peers["p"].state == "connected"
        assert len(conn.sent) == 1
        assert conn.sent[0].header.method == "connected"
        assert conn.sent[0].header.to == "p"

    @pytest.mark.asyncio
    async def test_failed_emits_disconnected_and_removes(self):
        peers: dict = {}
        conn = FakeConnection()
        pc, _created = self._create(peers=peers, conn=conn, session=FakeSession("show-abc"))
        peers["p"] = make_entry(pc)

        await pc.trigger_connection_state("failed")

        assert "p" not in peers
        assert pc.closed is True
        methods = [f.header.method for f in conn.sent]
        assert "disconnected" in methods
        disc = next(f for f in conn.sent if f.header.method == "disconnected")
        assert disc.payload == {"reason": "ice_failed"}

    @pytest.mark.asyncio
    async def test_closed_removes_without_event(self):
        peers: dict = {}
        conn = FakeConnection()
        pc, _created = self._create(peers=peers, conn=conn, session=FakeSession("show-abc"))
        peers["p"] = make_entry(pc)

        await pc.trigger_connection_state("closed")

        assert "p" not in peers
        assert pc.closed is True
        assert conn.sent == []


class TestSetupDataChannel:
    def test_message_parses_and_emits(self):
        dc = FakeDataChannel("starfish.control")
        entry = make_entry(FakePeerConnection(), {"starfish.control": dc})
        peers = {"p": entry}
        frames: EventStream[StarfishFrame] = EventStream()
        received: list[StarfishFrame] = []
        frames.subscribe(received.append)

        setup_data_channel(peer_id="p", dc=dc, peers=peers, frames=frames)

        frame = StarfishFrame(
            header=StarfishHeader(id="m1", resource="message", method="send", kind="request"),
            payload={"hi": 1},
        )
        dc.trigger_message(json.dumps(frame_to_dict(frame)))

        assert len(received) == 1
        assert received[0].header.id == "m1"
        assert received[0].payload == {"hi": 1}
        # Inbound RTC frames are tagged locally so topic receivers can enforce §17.
        assert received[0].header.transport == "rtc"

    def test_oversized_message_dropped(self):
        dc = FakeDataChannel("starfish.stream")
        entry = make_entry(FakePeerConnection(), {"starfish.stream": dc})
        peers = {"p": entry}
        frames: EventStream[StarfishFrame] = EventStream()
        received: list[StarfishFrame] = []
        frames.subscribe(received.append)

        setup_data_channel(peer_id="p", dc=dc, peers=peers, frames=frames)

        big = "x" * (MAX_RTC_STREAM_SIZE + 100)
        dc.trigger_message(json.dumps({"header": {}, "payload": big}))

        assert received == []

    def test_close_removes_channel(self):
        dc = FakeDataChannel("starfish.control")
        entry = make_entry(FakePeerConnection(), {"starfish.control": dc})
        peers = {"p": entry}
        frames: EventStream[StarfishFrame] = EventStream()

        setup_data_channel(peer_id="p", dc=dc, peers=peers, frames=frames)
        dc.trigger_close()

        assert "starfish.control" not in entry.channels


class TestTransportNotSerialized:
    """`transport` is a local receive-time annotation, never on the wire (spec §4.9)."""

    def test_frame_to_dict_omits_transport(self):
        frame = StarfishFrame(
            header=StarfishHeader(
                id="m1", resource="topic", method="message", kind="event", transport="rtc"
            ),
            payload={"x": 1},
        )
        assert "transport" not in frame_to_dict(frame)["header"]

    def test_frame_from_dict_ignores_transport(self):
        from starfish.types import frame_from_dict

        frame = frame_from_dict(
            {
                "header": {
                    "id": "m1",
                    "resource": "topic",
                    "method": "message",
                    "kind": "event",
                    "transport": "rtc",
                },
                "payload": {"x": 1},
            }
        )
        assert frame.header.transport is None
