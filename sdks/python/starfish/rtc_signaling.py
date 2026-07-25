"""RTC signaling handlers over WebSocket (spec §14).

Mirrors ``sdks/typescript/src/rtc-signaling.ts``. Handlers are ``async`` because
the Python ``Connection.send`` is a coroutine. Peer-connection creation and data
channel wiring are injected via ``SignalingContext`` so this module stays testable
without the real aiortc adapter (which lands in slice ``01kycmekr``).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Awaitable, Callable

from .connection import Connection
from .emitter import EventStream
from .id import next_id
from .rtc_types import (
    PeerEntry,
    RTCDataChannelLike,
    RTCPeerConnectionLike,
    SessionDescription,
    new_negotiation_state,
)
from .session import Session
from .types import StarfishFrame, StarfishHeader

DEFAULT_CHANNELS = ["control", "stream", "state"]


@dataclass
class SignalingContext:
    connection: Connection
    session: Session
    peers: dict[str, PeerEntry]
    frames: EventStream[StarfishFrame]
    create_peer_connection: Callable[[str], RTCPeerConnectionLike]
    setup_data_channel: Callable[..., None]
    update_peers: Callable[[], None]
    require_session: Callable[[], str]


def _ensure_answerer_entry(ctx: SignalingContext, peer_id: str, channels: list[str]) -> PeerEntry:
    """Create a peer entry (as the answerer/impolite-less side) and wire incoming
    data channels."""
    existing = ctx.peers.get(peer_id)
    if existing:
        return existing

    pc = ctx.create_peer_connection(peer_id)
    entry = PeerEntry(
        pc=pc,
        requested_channels=channels,
        state="connecting",
        is_initiator=False,
        neg=new_negotiation_state(False),
    )
    ctx.peers[peer_id] = entry
    ctx.update_peers()

    def on_datachannel(dc: RTCDataChannelLike) -> None:
        ctx.setup_data_channel(peer_id=peer_id, dc=dc, peers=ctx.peers, frames=ctx.frames)
        entry.channels[dc.label] = dc

    pc.on_datachannel = on_datachannel  # type: ignore[attr-defined]
    return entry


async def _send_signal(
    ctx: SignalingContext,
    method: str,
    kind: str,
    session: str,
    to: str,
    payload: dict[str, Any] | None = None,
) -> None:
    await ctx.connection.send(
        StarfishFrame(
            header=StarfishHeader(
                id=next_id("rtc"),
                resource="rtc",
                method=method,
                kind=kind,  # type: ignore[arg-type]
                session=session,
                to=to,
            ),
            payload=payload,
        )
    )


async def handle_connect(ctx: SignalingContext, frame: StarfishFrame) -> None:
    peer_id = frame.header.from_
    if not peer_id:
        return
    channels = (frame.payload or {}).get("channels") or DEFAULT_CHANNELS
    _ensure_answerer_entry(ctx, peer_id, channels)


async def handle_offer(ctx: SignalingContext, frame: StarfishFrame) -> None:
    peer_id = frame.header.from_
    if not peer_id:
        return

    entry = _ensure_answerer_entry(ctx, peer_id, DEFAULT_CHANNELS)
    pc, neg = entry.pc, entry.neg
    sdp = (frame.payload or {}).get("sdp")

    # Perfect negotiation (spec §18.3): detect an offer collision and let only the
    # polite peer roll back its own in-flight offer. The impolite peer ignores the
    # incoming offer, so the two sides never deadlock.
    ready_for_offer = not neg.making_offer and (
        pc.signaling_state == "stable" or neg.is_setting_remote_answer_pending
    )
    offer_collision = not ready_for_offer

    neg.ignore_offer = not neg.polite and offer_collision
    if neg.ignore_offer:
        return

    if offer_collision:
        await pc.set_local_description(SessionDescription(type="rollback", sdp=""))

    await pc.set_remote_description(SessionDescription(type="offer", sdp=sdp))

    answer = await pc.create_answer()
    await pc.set_local_description(answer)
    local = pc.local_description or answer

    session_name = ctx.require_session()
    await _send_signal(ctx, "answer", "event", session_name, peer_id, {"sdp": local.sdp})


async def handle_answer(ctx: SignalingContext, frame: StarfishFrame) -> None:
    peer_id = frame.header.from_
    if not peer_id:
        return

    entry = ctx.peers.get(peer_id)
    if not entry:
        return

    entry.neg.is_setting_remote_answer_pending = True
    try:
        sdp = (frame.payload or {}).get("sdp")
        await entry.pc.set_remote_description(SessionDescription(type="answer", sdp=sdp))
    finally:
        entry.neg.is_setting_remote_answer_pending = False


async def handle_ice(ctx: SignalingContext, frame: StarfishFrame) -> None:
    peer_id = frame.header.from_
    if not peer_id:
        return

    entry = ctx.peers.get(peer_id)
    if not entry:
        return

    try:
        await entry.pc.add_ice_candidate((frame.payload or {}).get("candidate"))
    except Exception:
        # A candidate for an offer we ignored (glare) is expected to fail; swallow it.
        if not entry.neg.ignore_offer:
            raise


async def handle_connected(ctx: SignalingContext, frame: StarfishFrame) -> None:
    peer_id = frame.header.from_
    if not peer_id:
        return

    entry = ctx.peers.get(peer_id)
    if not entry:
        return

    entry.state = "connected"
    ctx.update_peers()


async def handle_disconnected(ctx: SignalingContext, frame: StarfishFrame) -> None:
    peer_id = frame.header.from_
    if not peer_id:
        return

    entry = ctx.peers.get(peer_id)
    if not entry:
        return

    entry.pc.close()
    del ctx.peers[peer_id]
    ctx.update_peers()


SignalingHandler = Callable[[SignalingContext, StarfishFrame], Awaitable[None]]

SIGNALING_HANDLERS: dict[str, SignalingHandler] = {
    "connect": handle_connect,
    "offer": handle_offer,
    "answer": handle_answer,
    "ice": handle_ice,
    "connected": handle_connected,
    "disconnected": handle_disconnected,
}
