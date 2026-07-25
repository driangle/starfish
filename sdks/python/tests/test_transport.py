from __future__ import annotations

import pytest

from starfish.transport import (
    make_rtc_state,
    rtc_channel_for_delivery,
    select_transport,
)
from starfish.types import DeliveryOptions, StarfishFrame, StarfishHeader


def frame(resource: str, method: str, to=None, topic=None) -> StarfishFrame:
    return StarfishFrame(
        header=StarfishHeader(
            id="f1", resource=resource, method=method, kind="request", to=to, topic=topic
        )
    )


class FakeRTC:
    def __init__(self, connected: set[str]):
        self._connected = connected

    def is_peer_connected(self, peer_id: str) -> bool:
        return peer_id in self._connected

    def get_connected_peer_ids(self) -> list[str]:
        return list(self._connected)


def state(connected: set[str], topic_peers: dict[str, list[str]] | None = None):
    tp = topic_peers or {}
    return make_rtc_state(FakeRTC(connected), lambda t: tp.get(t, []))


class TestPreferWs:
    def test_prefer_ws_always_ws(self):
        d = DeliveryOptions(prefer_transport="ws")
        decision = select_transport(frame("message", "send", to="p"), d, state({"p"}))
        assert decision == {"transport": "ws"}


class TestPreferRtc:
    def test_rtc_when_peer_connected(self):
        d = DeliveryOptions(prefer_transport="rtc")
        decision = select_transport(frame("message", "send", to="p"), d, state({"p"}))
        assert decision == {"transport": "rtc", "peers": ["p"]}

    def test_falls_back_to_ws_when_no_peer(self):
        d = DeliveryOptions(prefer_transport="rtc")
        decision = select_transport(frame("message", "send", to="p"), d, state(set()))
        assert decision == {"transport": "ws"}

    def test_fallback_false_raises(self):
        d = DeliveryOptions(prefer_transport="rtc", fallback=False)
        with pytest.raises(RuntimeError, match="transport.unavailable"):
            select_transport(frame("message", "send", to="p"), d, state(set()))

    def test_no_rtc_state_falls_back(self):
        d = DeliveryOptions(prefer_transport="rtc")
        decision = select_transport(frame("message", "send", to="p"), d, None)
        assert decision == {"transport": "ws"}

    def test_only_connected_targets_selected(self):
        d = DeliveryOptions(prefer_transport="rtc")
        decision = select_transport(frame("message", "send", to=["p", "q"]), d, state({"p"}))
        assert decision == {"transport": "rtc", "peers": ["p"]}


class TestAuto:
    @pytest.mark.parametrize("resource", ["data", "session", "presence", "pool"])
    def test_control_resources_always_ws(self, resource):
        decision = select_transport(frame(resource, "op", to="p"), None, state({"p"}))
        assert decision == {"transport": "ws"}

    def test_message_send_rtc_when_connected(self):
        decision = select_transport(frame("message", "send", to="p"), None, state({"p"}))
        assert decision == {"transport": "rtc", "peers": ["p"]}

    def test_message_send_ws_when_not_connected(self):
        decision = select_transport(frame("message", "send", to="p"), None, state(set()))
        assert decision == {"transport": "ws"}

    def test_topic_publish_reliable_ws(self):
        d = DeliveryOptions(reliability="reliable")
        f = frame("topic", "publish", topic="pose")
        decision = select_transport(f, d, state({"p"}, {"pose": ["p"]}))
        assert decision == {"transport": "ws"}

    def test_topic_publish_unreliable_rtc(self):
        d = DeliveryOptions(reliability="unreliable")
        f = frame("topic", "publish", topic="pose")
        decision = select_transport(f, d, state({"p"}, {"pose": ["p"]}))
        assert decision == {"transport": "rtc", "peers": ["p"]}

    def test_topic_publish_unreliable_ws_when_no_peers(self):
        d = DeliveryOptions(reliability="unreliable")
        f = frame("topic", "publish", topic="pose")
        decision = select_transport(f, d, state(set(), {"pose": ["p"]}))
        assert decision == {"transport": "ws"}


class TestChannelForDelivery:
    def test_unreliable_uses_stream(self):
        assert (
            rtc_channel_for_delivery(DeliveryOptions(reliability="unreliable")) == "starfish.stream"
        )

    def test_reliable_uses_control(self):
        assert (
            rtc_channel_for_delivery(DeliveryOptions(reliability="reliable")) == "starfish.control"
        )

    def test_default_uses_control(self):
        assert rtc_channel_for_delivery(None) == "starfish.control"
