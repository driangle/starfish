from __future__ import annotations

import pytest

from starfish.topics import Topics
from starfish.types import (
    DeliveryOptions,
    HeaderOptions,
    PublishOptions,
    StarfishFrame,
    StarfishHeader,
)


class FakeConnection:
    def __init__(self):
        self.sent: list[StarfishFrame] = []

    async def send(self, frame: StarfishFrame) -> None:
        self.sent.append(frame)


class FakeSession:
    current = "show-abc"


class FakeRTC:
    def __init__(self, connected: set[str]):
        self._connected = connected
        self.peer_sends: list[tuple[str, str, StarfishFrame]] = []

    def is_peer_connected(self, peer_id: str) -> bool:
        return peer_id in self._connected

    def get_connected_peer_ids(self) -> list[str]:
        return list(self._connected)

    def send_to_peer(self, peer_id: str, channel: str, frame: StarfishFrame) -> None:
        self.peer_sends.append((peer_id, channel, frame))


def topic_peers_event(topic: str, subscribers: list[str]) -> StarfishFrame:
    return StarfishFrame(
        header=StarfishHeader(id="tp", resource="topic", method="peers", kind="event", topic=topic),
        payload={"subscribers": subscribers},
    )


def topic_message(topic: str, transport: str | None = None) -> StarfishFrame:
    return StarfishFrame(
        header=StarfishHeader(
            id="tm",
            resource="topic",
            method="message",
            kind="event",
            topic=topic,
            transport=transport,
        ),
        payload={"x": 1},
    )


class TestSubscriptionMap:
    def test_peers_event_stored(self):
        topics = Topics(FakeConnection(), FakeSession())  # type: ignore[arg-type]
        topics.handle_frame(topic_peers_event("pose", ["a", "b"]))
        assert set(topics.get_topic_peers("pose")) == {"a", "b"}

    def test_unknown_topic_has_no_peers(self):
        topics = Topics(FakeConnection(), FakeSession())  # type: ignore[arg-type]
        assert topics.get_topic_peers("nope") == []


class TestReceiverValidation:
    def test_rtc_message_for_unsubscribed_topic_dropped(self):
        topics = Topics(FakeConnection(), FakeSession())  # type: ignore[arg-type]
        received: list[StarfishFrame] = []
        topics.topic_stream("pose").subscribe(received.append)

        topics.handle_frame(topic_message("pose", transport="rtc"))

        assert received == []  # not subscribed → dropped

    def test_rtc_message_for_subscribed_topic_emitted(self):
        topics = Topics(FakeConnection(), FakeSession())  # type: ignore[arg-type]
        topics._subscriptions.add("pose")
        received: list[StarfishFrame] = []
        topics.topic_stream("pose").subscribe(received.append)

        topics.handle_frame(topic_message("pose", transport="rtc"))

        assert len(received) == 1

    def test_ws_message_emitted_regardless(self):
        topics = Topics(FakeConnection(), FakeSession())  # type: ignore[arg-type]
        received: list[StarfishFrame] = []
        topics.topic_stream("pose").subscribe(received.append)

        topics.handle_frame(topic_message("pose", transport=None))

        assert len(received) == 1


class TestPublishRouting:
    @pytest.mark.asyncio
    async def test_reliable_publish_goes_ws(self):
        conn = FakeConnection()
        rtc = FakeRTC({"a"})
        topics = Topics(conn, FakeSession(), rtc)  # type: ignore[arg-type]
        topics.handle_frame(topic_peers_event("pose", ["a"]))

        await topics.publish(
            "pose", {"v": 1}, HeaderOptions(delivery=DeliveryOptions(reliability="reliable"))
        )

        assert len(conn.sent) == 1
        assert rtc.peer_sends == []

    @pytest.mark.asyncio
    async def test_unreliable_publish_goes_rtc(self):
        conn = FakeConnection()
        rtc = FakeRTC({"a"})
        topics = Topics(conn, FakeSession(), rtc)  # type: ignore[arg-type]
        topics.handle_frame(topic_peers_event("pose", ["a"]))

        await topics.publish(
            "pose", {"v": 1}, HeaderOptions(delivery=DeliveryOptions(reliability="unreliable"))
        )

        assert conn.sent == []
        assert len(rtc.peer_sends) == 1
        peer_id, channel, _frame = rtc.peer_sends[0]
        assert peer_id == "a"
        assert channel == "starfish.stream"

    @pytest.mark.asyncio
    async def test_unreliable_publish_falls_back_to_ws_without_peers(self):
        conn = FakeConnection()
        rtc = FakeRTC(set())  # peer 'a' listed but not connected
        topics = Topics(conn, FakeSession(), rtc)  # type: ignore[arg-type]
        topics.handle_frame(topic_peers_event("pose", ["a"]))

        await topics.publish(
            "pose", {"v": 1}, HeaderOptions(delivery=DeliveryOptions(reliability="unreliable"))
        )

        assert len(conn.sent) == 1
        assert rtc.peer_sends == []

    @pytest.mark.asyncio
    async def test_retained_publish_forces_ws_over_rtc(self):
        # A retained publish must reach the server to be cached (§8.4): it rides
        # WS even with a connected RTC peer and prefer_transport="rtc".
        conn = FakeConnection()
        rtc = FakeRTC({"a"})
        topics = Topics(conn, FakeSession(), rtc)  # type: ignore[arg-type]
        topics.handle_frame(topic_peers_event("lights", ["a"]))

        await topics.publish(
            "lights",
            {"cue": "blackout"},
            PublishOptions(retain=True, delivery=DeliveryOptions(prefer_transport="rtc")),
        )

        assert len(conn.sent) == 1
        assert conn.sent[0].header.retain is True
        assert rtc.peer_sends == []


class TestUnsubscribeClearsPeers:
    @pytest.mark.asyncio
    async def test_unsubscribe_clears_topic_peers(self):
        conn = FakeConnection()
        topics = Topics(conn, FakeSession())  # type: ignore[arg-type]
        topics.handle_frame(topic_peers_event("pose", ["a"]))
        assert topics.get_topic_peers("pose") == ["a"]

        await topics.unsubscribe("pose")

        assert topics.get_topic_peers("pose") == []
