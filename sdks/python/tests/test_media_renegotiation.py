"""Unit tests for media renegotiation (spec §18.3).

aiortc has no ``negotiationneeded`` event, so track changes drive
:meth:`RTC.renegotiate` explicitly. These tests cover the perfect-negotiation
offer path and the deferral/flush that avoids glare deadlocks: a renegotiation
requested mid-negotiation is held until signaling returns to ``stable``.
"""

from __future__ import annotations

from starfish.rtc import RTC
from starfish.rtc_types import RTCOptions

from .rtc_helpers import FakeConnection, FakePeerConnection, FakeSession, make_factory


async def _connected_peer() -> tuple[RTC, FakeConnection, FakePeerConnection]:
    connection = FakeConnection()
    session = FakeSession()
    factory, created = make_factory()
    rtc = RTC(connection, session, RTCOptions(factory=factory))
    await rtc.connect("peer_x")
    pc = created[-1]
    await pc.trigger_connection_state("connected")
    connection.sent.clear()
    return rtc, connection, pc


def _offers(connection: FakeConnection) -> list:
    return [
        f
        for f in connection.sent
        if f.header.resource == "rtc" and f.header.method == "offer" and f.header.to == "peer_x"
    ]


async def test_renegotiate_sends_offer_when_stable():
    rtc, connection, pc = await _connected_peer()

    await rtc.renegotiate("peer_x")

    offers = _offers(connection)
    assert len(offers) == 1
    assert offers[0].payload["sdp"] == "mock-offer-sdp"
    assert rtc._peers["peer_x"].neg.making_offer is False


async def test_renegotiate_defers_when_not_stable_then_flushes_on_stable():
    rtc, connection, pc = await _connected_peer()
    pc.signaling_state = "have-local-offer"  # mid-negotiation

    await rtc.renegotiate("peer_x")

    entry = rtc._peers["peer_x"]
    assert entry.reneg_pending is True
    assert _offers(connection) == []

    # Signaling returns to stable → the pending renegotiation flushes.
    await pc.trigger_signaling_state("stable")

    assert entry.reneg_pending is False
    assert len(_offers(connection)) == 1


async def test_renegotiate_noop_while_making_offer():
    rtc, connection, pc = await _connected_peer()
    rtc._peers["peer_x"].neg.making_offer = True

    await rtc.renegotiate("peer_x")

    assert rtc._peers["peer_x"].reneg_pending is True
    assert _offers(connection) == []


async def test_renegotiate_ignores_unknown_peer():
    rtc, connection, _ = await _connected_peer()

    await rtc.renegotiate("ghost")

    assert _offers(connection) == []
