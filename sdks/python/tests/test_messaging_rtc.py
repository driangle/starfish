from __future__ import annotations

import pytest

from starfish.messaging import Messaging
from starfish.types import DeliveryOptions, HeaderOptions, StarfishFrame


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


class TestSendRouting:
    @pytest.mark.asyncio
    async def test_no_rtc_goes_ws(self):
        conn = FakeConnection()
        msg = Messaging(conn, FakeSession())  # type: ignore[arg-type]
        await msg.send("a", {"hi": 1})
        assert len(conn.sent) == 1

    @pytest.mark.asyncio
    async def test_auto_uses_rtc_when_connected(self):
        conn = FakeConnection()
        rtc = FakeRTC({"a"})
        msg = Messaging(conn, FakeSession(), rtc)  # type: ignore[arg-type]
        await msg.send("a", {"hi": 1})
        assert conn.sent == []
        assert len(rtc.peer_sends) == 1
        assert rtc.peer_sends[0][0] == "a"
        assert rtc.peer_sends[0][1] == "starfish.control"

    @pytest.mark.asyncio
    async def test_auto_uses_ws_when_not_connected(self):
        conn = FakeConnection()
        rtc = FakeRTC(set())
        msg = Messaging(conn, FakeSession(), rtc)  # type: ignore[arg-type]
        await msg.send("a", {"hi": 1})
        assert len(conn.sent) == 1
        assert rtc.peer_sends == []

    @pytest.mark.asyncio
    async def test_prefer_ws_forces_ws(self):
        conn = FakeConnection()
        rtc = FakeRTC({"a"})
        msg = Messaging(conn, FakeSession(), rtc)  # type: ignore[arg-type]
        await msg.send(
            "a", {"hi": 1}, HeaderOptions(delivery=DeliveryOptions(prefer_transport="ws"))
        )
        assert len(conn.sent) == 1
        assert rtc.peer_sends == []

    @pytest.mark.asyncio
    async def test_unreliable_uses_stream_channel(self):
        conn = FakeConnection()
        rtc = FakeRTC({"a"})
        msg = Messaging(conn, FakeSession(), rtc)  # type: ignore[arg-type]
        await msg.send(
            "a", {"hi": 1}, HeaderOptions(delivery=DeliveryOptions(reliability="unreliable"))
        )
        assert rtc.peer_sends[0][1] == "starfish.stream"

    @pytest.mark.asyncio
    async def test_multiple_targets_fan_out_to_connected(self):
        conn = FakeConnection()
        rtc = FakeRTC({"a"})  # only 'a' connected
        msg = Messaging(conn, FakeSession(), rtc)  # type: ignore[arg-type]
        await msg.send(["a", "b"], {"hi": 1})
        # 'a' over RTC; 'b' has no RTC path so the whole set resolves to just 'a'
        assert [p for p, _c, _f in rtc.peer_sends] == ["a"]

    @pytest.mark.asyncio
    async def test_broadcast_always_ws(self):
        conn = FakeConnection()
        rtc = FakeRTC({"a"})
        msg = Messaging(conn, FakeSession(), rtc)  # type: ignore[arg-type]
        await msg.broadcast({"hi": 1})
        assert len(conn.sent) == 1
        assert rtc.peer_sends == []
