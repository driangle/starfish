from __future__ import annotations

from typing import Any

import pytest

from starfish.emitter import EventStream
from starfish.rtc_signaling import SIGNALING_HANDLERS, SignalingContext
from starfish.rtc_types import PeerEntry
from starfish.types import StarfishFrame

from .rtc_helpers import FakeConnection, FakePeerConnection, incoming, make_factory


def make_ctx() -> tuple[SignalingContext, FakeConnection, list[FakePeerConnection]]:
    conn = FakeConnection()
    peers: dict[str, PeerEntry] = {}
    factory, created = make_factory()
    setup_calls: list[dict[str, Any]] = []

    def create_peer_connection(peer_id: str) -> FakePeerConnection:
        return factory()

    def setup_data_channel(**kwargs: Any) -> None:
        setup_calls.append(kwargs)

    ctx = SignalingContext(
        connection=conn,  # type: ignore[arg-type]
        session=None,  # type: ignore[arg-type]
        peers=peers,
        frames=EventStream(),
        create_peer_connection=create_peer_connection,
        setup_data_channel=setup_data_channel,
        update_peers=lambda: None,
        require_session=lambda: "show-abc",
    )
    ctx._setup_calls = setup_calls  # type: ignore[attr-defined]
    return ctx, conn, created


async def dispatch(ctx: SignalingContext, frame: StarfishFrame) -> None:
    await SIGNALING_HANDLERS[frame.header.method](ctx, frame)


class TestSignaling:
    @pytest.mark.asyncio
    async def test_connect_creates_answerer_entry(self):
        ctx, _conn, created = make_ctx()
        await dispatch(ctx, incoming("connect", "peer-b", {"channels": ["control"]}))

        assert "peer-b" in ctx.peers
        entry = ctx.peers["peer-b"]
        assert entry.is_initiator is False
        assert entry.neg.polite is True  # answerer is polite
        assert entry.requested_channels == ["control"]
        assert len(created) == 1

    @pytest.mark.asyncio
    async def test_connect_defaults_channels(self):
        ctx, _conn, _created = make_ctx()
        await dispatch(ctx, incoming("connect", "peer-b"))
        assert ctx.peers["peer-b"].requested_channels == ["control", "stream", "state"]

    @pytest.mark.asyncio
    async def test_offer_produces_answer_frame(self):
        ctx, conn, created = make_ctx()
        await dispatch(ctx, incoming("offer", "peer-b", {"sdp": "remote-offer"}))

        pc = created[0]
        # Applied the remote offer, then created + set a local answer.
        assert pc.remote_descriptions[0].type == "offer"
        assert pc.remote_descriptions[0].sdp == "remote-offer"
        assert pc.local_descriptions[-1].type == "answer"

        assert len(conn.sent) == 1
        answer = conn.sent[0]
        assert answer.header.resource == "rtc"
        assert answer.header.method == "answer"
        assert answer.header.kind == "event"
        assert answer.header.to == "peer-b"
        assert answer.payload == {"sdp": "mock-answer-sdp"}

    @pytest.mark.asyncio
    async def test_offer_reuses_existing_entry(self):
        ctx, _conn, created = make_ctx()
        await dispatch(ctx, incoming("connect", "peer-b"))
        await dispatch(ctx, incoming("offer", "peer-b", {"sdp": "x"}))
        assert len(created) == 1  # no second peer connection

    @pytest.mark.asyncio
    async def test_offer_glare_impolite_ignores(self):
        ctx, conn, _created = make_ctx()
        # Make peer-b the initiator (impolite) with an in-flight offer.
        await dispatch(ctx, incoming("connect", "peer-b"))
        entry = ctx.peers["peer-b"]
        entry.neg.polite = False
        entry.neg.making_offer = True

        await dispatch(ctx, incoming("offer", "peer-b", {"sdp": "collide"}))

        assert entry.neg.ignore_offer is True
        assert conn.sent == []  # impolite peer sends no answer

    @pytest.mark.asyncio
    async def test_offer_glare_polite_rolls_back(self):
        ctx, conn, created = make_ctx()
        await dispatch(ctx, incoming("connect", "peer-b"))
        entry = ctx.peers["peer-b"]
        entry.neg.polite = True
        entry.neg.making_offer = True

        await dispatch(ctx, incoming("offer", "peer-b", {"sdp": "collide"}))

        pc = created[0]
        assert entry.neg.ignore_offer is False
        assert pc.local_descriptions[0].type == "rollback"
        assert len(conn.sent) == 1  # polite peer still answers

    @pytest.mark.asyncio
    async def test_answer_sets_remote_description(self):
        ctx, _conn, created = make_ctx()
        await dispatch(ctx, incoming("connect", "peer-b"))
        await dispatch(ctx, incoming("answer", "peer-b", {"sdp": "the-answer"}))

        pc = created[0]
        assert pc.remote_descriptions[-1].type == "answer"
        assert pc.remote_descriptions[-1].sdp == "the-answer"
        assert ctx.peers["peer-b"].neg.is_setting_remote_answer_pending is False

    @pytest.mark.asyncio
    async def test_answer_unknown_peer_is_noop(self):
        ctx, _conn, created = make_ctx()
        await dispatch(ctx, incoming("answer", "ghost", {"sdp": "x"}))
        assert created == []

    @pytest.mark.asyncio
    async def test_ice_adds_candidate(self):
        ctx, _conn, created = make_ctx()
        await dispatch(ctx, incoming("connect", "peer-b"))
        await dispatch(ctx, incoming("ice", "peer-b", {"candidate": {"candidate": "cand"}}))
        assert created[0].ice_candidates == [{"candidate": "cand"}]

    @pytest.mark.asyncio
    async def test_ice_swallows_error_when_ignoring_offer(self):
        ctx, _conn, created = make_ctx()
        await dispatch(ctx, incoming("connect", "peer-b"))
        entry = ctx.peers["peer-b"]
        entry.neg.ignore_offer = True
        created[0]._add_ice_raises = True

        # Should not raise.
        await dispatch(ctx, incoming("ice", "peer-b", {"candidate": {}}))

    @pytest.mark.asyncio
    async def test_ice_raises_when_not_ignoring_offer(self):
        ctx, _conn, created = make_ctx()
        await dispatch(ctx, incoming("connect", "peer-b"))
        created[0]._add_ice_raises = True

        with pytest.raises(RuntimeError):
            await dispatch(ctx, incoming("ice", "peer-b", {"candidate": {}}))

    @pytest.mark.asyncio
    async def test_connected_marks_state(self):
        ctx, _conn, _created = make_ctx()
        await dispatch(ctx, incoming("connect", "peer-b"))
        await dispatch(ctx, incoming("connected", "peer-b"))
        assert ctx.peers["peer-b"].state == "connected"

    @pytest.mark.asyncio
    async def test_disconnected_closes_and_removes(self):
        ctx, _conn, created = make_ctx()
        await dispatch(ctx, incoming("connect", "peer-b"))
        await dispatch(ctx, incoming("disconnected", "peer-b", {"reason": "ice_failed"}))
        assert "peer-b" not in ctx.peers
        assert created[0].closed is True

    @pytest.mark.asyncio
    async def test_missing_from_is_noop(self):
        ctx, _conn, created = make_ctx()
        frame = incoming("connect", "peer-b")
        frame.header.from_ = None
        await dispatch(ctx, frame)
        assert ctx.peers == {}
        assert created == []
