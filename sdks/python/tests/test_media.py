"""Unit tests for the realtime media plane (spec §18).

Mirror ``sdks/typescript/src/media.test.ts``: a real :class:`RTC` driven by a fake
peer-connection factory, exercising scope resolution, the ``Publication`` handle,
inbound remote media, membership churn, and publisher registration.
"""

from __future__ import annotations

import asyncio
import json

import pytest

from starfish.media import Media
from starfish.media_types import ShareOptions
from starfish.rtc import RTC
from starfish.rtc_types import RTCOptions
from starfish.types import StarfishFrame, StarfishHeader

from .rtc_helpers import FakeConnection, FakePeerConnection, FakeSession, FakeTrack


class FakeTopics:
    def __init__(self) -> None:
        self.subscribed: list[str] = []
        self.unsubscribed: list[str] = []

    async def subscribe(self, topic: str, callback=None) -> dict:
        self.subscribed.append(topic)
        return {}

    async def unsubscribe(self, topic: str) -> None:
        self.unsubscribed.append(topic)


class Stack:
    def __init__(self) -> None:
        self.connection = FakeConnection()
        self.session = FakeSession()
        self.topics = FakeTopics()
        self._next: FakePeerConnection | None = None
        self.pcs: dict[str, FakePeerConnection] = {}

        def factory(ice_servers=None) -> FakePeerConnection:
            pc = FakePeerConnection(ice_servers)
            self._next = pc
            return pc

        self.rtc = RTC(self.connection, self.session, RTCOptions(factory=factory))
        self.media = Media(self.rtc, self.session, self.connection, self.topics)

    async def connect_peer(self, peer_id: str) -> FakePeerConnection:
        await self.rtc.connect(peer_id)
        pc = self._next
        assert pc is not None
        self.pcs[peer_id] = pc
        await pc.trigger_connection_state("connected")
        return pc


def _last_media_map(pc: FakePeerConnection) -> dict | None:
    control = pc.data_channels["starfish.control"]
    for data in reversed(control.sent):
        frame = json.loads(data)
        if frame["header"]["resource"] == "media" and frame["header"]["method"] == "map":
            return frame
    return None


def _topic_peers_frame(topic: str, subscribers: list[str]) -> StarfishFrame:
    return StarfishFrame(
        header=StarfishHeader(id="tp", resource="topic", method="peers", kind="event", topic=topic),
        payload={"subscribers": subscribers},
    )


def _media_map_frame(from_: str, tracks: list[dict]) -> StarfishFrame:
    return StarfishFrame(
        header=StarfishHeader(id="mm", resource="media", method="map", kind="event", from_=from_),
        payload={"tracks": tracks},
    )


@pytest.fixture
def stack() -> Stack:
    return Stack()


# --- share — scope resolution ---


async def test_session_scope_shares_to_every_peer(stack: Stack):
    pc_a = await stack.connect_peer("peer_a")
    pc_b = await stack.connect_peer("peer_b")

    stack.media.share(FakeTrack("video", id="cam"))

    assert len(pc_a.senders) == 1
    assert len(pc_b.senders) == 1
    assert _last_media_map(pc_a)["payload"]["tracks"] == [{"trackId": "cam", "topic": None}]


async def test_audience_scope_only_shares_to_listed_peers(stack: Stack):
    pc_a = await stack.connect_peer("peer_a")
    pc_b = await stack.connect_peer("peer_b")

    stack.media.share(FakeTrack("video"), ShareOptions(to=["peer_a"]))

    assert len(pc_a.senders) == 1
    assert len(pc_b.senders) == 0


async def test_topic_scope_shares_only_to_subscribers_and_tags_map(stack: Stack):
    pc_a = await stack.connect_peer("peer_a")
    pc_b = await stack.connect_peer("peer_b")

    stack.media.handle_frame(_topic_peers_frame("stage", ["peer_a"]))
    stack.media.share(FakeTrack("video", id="stage-cam"), ShareOptions(topic="stage"))

    assert len(pc_a.senders) == 1
    assert len(pc_b.senders) == 0
    assert _last_media_map(pc_a)["payload"]["tracks"] == [
        {"trackId": "stage-cam", "topic": "stage"}
    ]


# --- Publication handle ---


async def test_set_enabled_toggles_track(stack: Stack):
    await stack.connect_peer("peer_a")
    track = FakeTrack("video")
    pub = stack.media.share(track)

    pub.set_enabled(False)
    assert track.enabled is False
    pub.set_enabled(True)
    assert track.enabled is True


async def test_replace_track_swaps_on_every_sender(stack: Stack):
    pc = await stack.connect_peer("peer_a")
    pub = stack.media.share(FakeTrack("video"))
    sender = pc.senders[0]

    replacement = FakeTrack("video")
    await pub.replace_track(replacement)

    assert sender.track is replacement


async def test_stop_removes_tracks_from_all_peers_and_stops_them(stack: Stack):
    pc = await stack.connect_peer("peer_a")
    track = FakeTrack("video")
    pub = stack.media.share(track)
    assert len(pc.senders) == 1

    pub.stop()

    assert len(pc.senders) == 0
    assert track.stopped is True


# --- receiving remote media ---


async def test_surfaces_inbound_track_as_remote_stream(stack: Stack):
    pc = await stack.connect_peer("peer_a")
    stack.media.handle_frame(_media_map_frame("peer_a", [{"trackId": "s1", "topic": "stage"}]))

    events = []
    stack.media.on("stream", events.append)

    pc.trigger_track(FakeTrack("video", id="s1"))

    assert len(events) == 1
    assert events[0].peer_id == "peer_a"
    assert events[0].topic == "stage"
    assert events[0].track.id == "s1"
    assert len(stack.media.remote.value) == 1


async def test_retags_remote_stream_when_map_arrives_after_track(stack: Stack):
    pc = await stack.connect_peer("peer_a")

    pc.trigger_track(FakeTrack("video", id="s1"))
    assert stack.media.remote.value[0].topic is None

    stack.media.handle_frame(_media_map_frame("peer_a", [{"trackId": "s1", "topic": "stage"}]))
    assert stack.media.remote.value[0].topic == "stage"


async def test_streamended_when_peer_disconnects(stack: Stack):
    pc = await stack.connect_peer("peer_a")
    pc.trigger_track(FakeTrack("video", id="s1"))
    assert len(stack.media.remote.value) == 1

    ended = []
    stack.media.on("streamended", ended.append)

    await pc.trigger_connection_state("disconnected")

    assert len(ended) == 1
    assert ended[0].peer_id == "peer_a"
    assert stack.media.remote.value == []


async def test_streamended_when_inbound_track_ends(stack: Stack):
    pc = await stack.connect_peer("peer_a")
    track = FakeTrack("video", id="s1")
    pc.trigger_track(track)

    ended = []
    stack.media.on("streamended", ended.append)

    track.trigger_ended()

    assert len(ended) == 1
    assert stack.media.remote.value == []


async def test_streams_async_iterator_yields_known_and_new(stack: Stack):
    pc = await stack.connect_peer("peer_a")
    pc.trigger_track(FakeTrack("video", id="s1"))

    it = stack.media.streams()
    first = await it.__anext__()
    assert first.track.id == "s1"

    pc.trigger_track(FakeTrack("video", id="s2"))
    second = await it.__anext__()
    assert second.track.id == "s2"


# --- membership churn ---


async def test_applies_existing_session_publication_to_late_peer(stack: Stack):
    await stack.connect_peer("peer_a")
    stack.media.share(FakeTrack("video", id="cam"))

    pc_b = await stack.connect_peer("peer_b")

    assert len(pc_b.senders) == 1
    assert _last_media_map(pc_b)["payload"]["tracks"] == [{"trackId": "cam", "topic": None}]


async def test_topic_publication_follows_subscriber_membership(stack: Stack):
    pc = await stack.connect_peer("peer_a")
    stack.media.share(FakeTrack("video", id="stage-cam"), ShareOptions(topic="stage"))
    # Not yet a subscriber → no track.
    assert len(pc.senders) == 0

    stack.media.handle_frame(_topic_peers_frame("stage", ["peer_a"]))
    assert len(pc.senders) == 1

    stack.media.handle_frame(_topic_peers_frame("stage", []))
    assert len(pc.senders) == 0


# --- subscribe ---


async def test_subscribe_delegates_to_topics(stack: Stack):
    await stack.media.subscribe("stage")
    assert stack.topics.subscribed == ["stage"]

    await stack.media.unsubscribe("stage")
    assert stack.topics.unsubscribed == ["stage"]


# --- publisher registration (§17.2) ---


async def _flush() -> None:
    """Let fire-and-forget registrar sends (scheduled via ensure_future) run."""
    for _ in range(3):
        await asyncio.sleep(0)


def _topic_intents(stack: Stack, method: str) -> list[StarfishFrame]:
    return [
        f
        for f in stack.connection.sent
        if f.header.resource == "topic" and f.header.method == method
    ]


async def test_registers_publisher_interest_on_topic_share(stack: Stack):
    stack.media.share(FakeTrack("video", id="cam"), ShareOptions(topic="stage"))
    await _flush()

    registers = _topic_intents(stack, "register")
    assert len(registers) == 1
    assert registers[0].header.topic == "stage"


async def test_no_registration_for_session_or_audience(stack: Stack):
    stack.media.share(FakeTrack("video", id="cam"))
    stack.media.share(FakeTrack("video", id="cam2"), ShareOptions(to=["peer_a"]))
    await _flush()

    assert _topic_intents(stack, "register") == []


async def test_withdraws_interest_when_topic_publication_stops(stack: Stack):
    pub = stack.media.share(FakeTrack("video", id="cam"), ShareOptions(topic="stage"))
    pub.stop()
    await _flush()

    unregisters = _topic_intents(stack, "unregister")
    assert len(unregisters) == 1
    assert unregisters[0].header.topic == "stage"


async def test_registers_once_for_two_publications_on_same_topic(stack: Stack):
    a = stack.media.share(FakeTrack("video", id="cam-a"), ShareOptions(topic="stage"))
    b = stack.media.share(FakeTrack("video", id="cam-b"), ShareOptions(topic="stage"))
    await _flush()
    assert len(_topic_intents(stack, "register")) == 1

    a.stop()
    await _flush()
    assert _topic_intents(stack, "unregister") == []

    b.stop()
    await _flush()
    assert len(_topic_intents(stack, "unregister")) == 1


# --- escape hatch ---


async def test_get_peer_connection_returns_live_pc(stack: Stack):
    pc = await stack.connect_peer("peer_a")
    assert stack.media.get_peer_connection("peer_a") is pc
    assert stack.media.get_peer_connection("nope") is None
