"""Integration tests: WebRTC data-plane (Python SDK <-> server).

These drive real aiortc peer connections through the server's WebSocket signaling
relay, so they need STUN reachability and are slower than the WS-only tests.
"""

from __future__ import annotations

import asyncio

import pytest

from starfish import JoinOptions, StarfishClient, StarfishFrame

from .conftest import create_client, unique_session


async def _wait(predicate, timeout: float = 15.0, interval: float = 0.1) -> bool:
    elapsed = 0.0
    while elapsed < timeout:
        if predicate():
            return True
        await asyncio.sleep(interval)
        elapsed += interval
    return False


async def _connected_pair(clients: list[StarfishClient]) -> tuple[StarfishClient, StarfishClient]:
    session = unique_session()
    a = create_client("rtc-a", rtc=True)
    b = create_client("rtc-b", rtc=True)
    clients.extend([a, b])
    for c in (a, b):
        await c.connect()
        await c.join(session, JoinOptions(create=True))

    await a.connect_rtc(b.client_id)
    ok = await _wait(
        lambda: a._rtc.is_peer_connected(b.client_id) and b._rtc.is_peer_connected(a.client_id)
    )
    assert ok, "RTC peers did not reach connected state"
    return a, b


@pytest.mark.asyncio
class TestRTCDataPlane:
    async def test_rtc_connect_establishes_peers(self, clients: list[StarfishClient]):
        a, b = await _connected_pair(clients)

        assert a._rtc.is_peer_connected(b.client_id)
        assert b._rtc.is_peer_connected(a.client_id)

        # Observables reflect the connected peer and its channels.
        a_peers = a.rtc_peers.value
        assert [p.peer_id for p in a_peers] == [b.client_id]
        assert a_peers[0].state == "connected"
        assert set(a_peers[0].channels) == {"starfish.control", "starfish.stream", "starfish.state"}

    async def test_rtc_control_channel_message(self, clients: list[StarfishClient]):
        a, b = await _connected_pair(clients)

        got: list[StarfishFrame] = []
        b.on(lambda f: got.append(f) if f.header.resource == "message" else None)

        # Wait for the control channel to open on the initiator side.
        assert await _wait(
            lambda: (
                (dc := a._rtc._peers[b.client_id].channels.get("starfish.control")) is not None
                and dc.ready_state == "open"
            )
        )

        a.rtc_send(b.client_id, "starfish.control", {"cue": "go"})

        assert await _wait(lambda: any(f.payload == {"cue": "go"} for f in got))

    async def test_message_send_routes_over_rtc(self, clients: list[StarfishClient]):
        """`send(preferTransport="rtc")` should deliver peer-to-peer over the data
        channel and be observed by the receiver via the normal event stream."""
        from starfish import DeliveryOptions, HeaderOptions

        a, b = await _connected_pair(clients)

        assert await _wait(
            lambda: (
                (dc := a._rtc._peers[b.client_id].channels.get("starfish.control")) is not None
                and dc.ready_state == "open"
            )
        )

        got: list[StarfishFrame] = []
        b.on(lambda f: got.append(f) if f.header.resource == "message" else None)

        await a.send(
            b.client_id,
            {"gesture": "wave"},
            HeaderOptions(delivery=DeliveryOptions(prefer_transport="rtc")),
        )

        assert await _wait(lambda: any(f.payload == {"gesture": "wave"} for f in got))

    async def test_disconnect_rtc_tears_down_peer(self, clients: list[StarfishClient]):
        a, b = await _connected_pair(clients)

        await a.disconnect_rtc(b.client_id)

        assert not a._rtc.has_peer(b.client_id)
        assert a.rtc_peers.value == []
