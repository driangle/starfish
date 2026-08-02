"""Integration tests: WebRTC media plane (Python SDK <-> server).

Two real aiortc peers connect through the server's WebSocket signaling relay, then
one shares a media track and the other receives it as a ``RemoteStream``. These
drive real renegotiation over the ``rtc`` frames, so they need STUN reachability
and are slower than the WS-only tests.
"""

from __future__ import annotations

import asyncio

import pytest

from starfish import JoinOptions, RemoteStream, StarfishClient

from .conftest import create_client, unique_session


async def _wait(predicate, timeout: float = 20.0, interval: float = 0.1) -> bool:
    elapsed = 0.0
    while elapsed < timeout:
        if predicate():
            return True
        await asyncio.sleep(interval)
        elapsed += interval
    return False


async def _connected_pair(clients: list[StarfishClient]) -> tuple[StarfishClient, StarfishClient]:
    session = unique_session()
    a = create_client("media-a", rtc=True)
    b = create_client("media-b", rtc=True)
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
class TestMediaPlane:
    async def test_two_peers_exchange_a_track(self, clients: list[StarfishClient]):
        from aiortc.mediastreams import AudioStreamTrack

        a, b = await _connected_pair(clients)

        received: list[RemoteStream] = []
        b.media.on("stream", received.append)

        track = AudioStreamTrack()
        a.media.share(track)

        assert await _wait(lambda: len(received) >= 1), "remote track was not received"

        stream = received[0]
        assert stream.peer_id == a.client_id
        assert stream.track.kind == "audio"
        # Session scope carries no media topic.
        assert stream.topic is None
        # Reactive view agrees with the event.
        assert any(rs.track.kind == "audio" for rs in b.media.remote.value)

    async def test_streams_async_iterator_yields_remote_track(self, clients: list[StarfishClient]):
        from aiortc.mediastreams import AudioStreamTrack

        a, b = await _connected_pair(clients)

        a.media.share(AudioStreamTrack())

        async def first_stream() -> RemoteStream:
            async for rs in b.media.streams():
                return rs
            raise AssertionError("iterator ended before yielding")

        stream = await asyncio.wait_for(first_stream(), timeout=20.0)
        assert stream.peer_id == a.client_id
        assert stream.track.kind == "audio"
