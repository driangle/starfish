"""RTC orchestrator: peer connections, data channels, and peer observables.

Mirrors ``sdks/typescript/src/rtc.ts``. Owns the peer map, drives the initiator
side of the connection handshake, routes data-channel sends, and exposes the
``rtc_peers`` observable. Incoming signaling is dispatched to the handlers from
``rtc_signaling`` (slice ``01kycmekq``).
"""

from __future__ import annotations

import asyncio
import json
from typing import Any

from .connection import Connection
from .emitter import EventStream, Observable
from .id import next_id
from .limits import MAX_RTC_CONTROL_SIZE, validate_payload_size
from .media_types import RemoteTrackEvent
from .rtc_peer_connection import (
    CHANNEL_CONFIGS,
    CHANNEL_SIZE_LIMITS,
    create_peer_connection,
    setup_data_channel,
)
from .rtc_signaling import SIGNALING_HANDLERS, SignalingContext
from .rtc_types import (
    PeerEntry,
    RTCOptions,
    RTCPeerConnectionLike,
    RTCPeerInfo,
    RTCPeerState,
    new_negotiation_state,
)
from .session import Session
from .types import StarfishFrame, StarfishHeader, frame_to_dict

DEFAULT_CHANNELS = ["control", "stream", "state"]


class RTC:
    def __init__(self, connection: Connection, session: Session, rtc_options: RTCOptions) -> None:
        self._connection = connection
        self._session = session
        self._rtc_options = rtc_options
        self._peers: dict[str, PeerEntry] = {}

        self.rtc_peers: Observable[list[RTCPeerInfo]] = Observable([])
        self.frames: EventStream[StarfishFrame] = EventStream()
        # Inbound remote media tracks (§18.4), consumed by the media receiver.
        self.remote_tracks: EventStream[RemoteTrackEvent] = EventStream()

        self._signaling_ctx = SignalingContext(
            connection=connection,
            session=session,
            peers=self._peers,
            frames=self.frames,
            create_peer_connection=self._create_peer_connection,
            setup_data_channel=setup_data_channel,
            update_peers=self._update_observable,
            require_session=self._require_session,
        )

    # --- Connection lifecycle ---

    async def connect(self, peer_id: str, channels: list[str] | None = None) -> None:
        channels = channels or DEFAULT_CHANNELS
        session_name = self._require_session()

        pc = self._create_peer_connection(peer_id)
        entry = PeerEntry(
            pc=pc,
            requested_channels=channels,
            state="connecting",
            is_initiator=True,
            neg=new_negotiation_state(True),
        )
        self._peers[peer_id] = entry
        self._update_observable()

        for ch in channels:
            config = CHANNEL_CONFIGS.get(ch)
            if not config:
                continue
            dc = pc.create_data_channel(config["label"], config["opts"])  # type: ignore[attr-defined]
            setup_data_channel(peer_id=peer_id, dc=dc, peers=self._peers, frames=self.frames)
            entry.channels[config["label"]] = dc

        await self._send_signal("connect", "request", session_name, peer_id, {"channels": channels})

        offer = await pc.create_offer()
        await pc.set_local_description(offer)
        local = pc.local_description or offer
        await self._send_signal("offer", "event", session_name, peer_id, {"sdp": local.sdp})

    async def disconnect(self, peer_id: str) -> None:
        entry = self._peers.get(peer_id)
        if not entry:
            return

        entry.pc.close()
        del self._peers[peer_id]
        self._update_observable()

        session_name = self._session.current
        if session_name:
            await self._send_signal(
                "disconnected", "event", session_name, peer_id, {"reason": "local_close"}
            )

    def close_all(self) -> None:
        for entry in self._peers.values():
            entry.pc.close()
        self._peers.clear()
        self._update_observable()

    # --- Messaging over data channels ---

    def send(self, peer_id: str, channel: str, payload: Any) -> None:
        self.send_to_peer(
            peer_id,
            channel,
            StarfishFrame(
                header=StarfishHeader(
                    id=next_id("rtc"),
                    resource="message",
                    method="send",
                    kind="request",
                    session=self._session.current,
                    to=peer_id,
                ),
                payload=payload,
            ),
        )

    def send_to_peer(self, peer_id: str, channel: str, frame: StarfishFrame) -> None:
        entry = self._peers.get(peer_id)
        if not entry:
            raise RuntimeError(f"No RTC connection to peer: {peer_id}")

        dc = entry.channels.get(channel)
        if dc is None or dc.ready_state != "open":
            raise RuntimeError(f"DataChannel {channel} not open for peer: {peer_id}")

        data = json.dumps(frame_to_dict(frame))
        limit = CHANNEL_SIZE_LIMITS.get(channel, MAX_RTC_CONTROL_SIZE)
        validate_payload_size(data, limit, f"RTC {channel} payload")
        dc.send(data)

    # --- Signaling dispatch ---

    def handle_frame(self, frame: StarfishFrame) -> None:
        handler = SIGNALING_HANDLERS.get(frame.header.method)
        if handler:
            asyncio.ensure_future(handler(self._signaling_ctx, frame))

    # --- Peer state accessors (mirror rtc.ts) ---

    def get_peer_state(self, peer_id: str) -> RTCPeerState | None:
        entry = self._peers.get(peer_id)
        return entry.state if entry else None

    def has_peer(self, peer_id: str) -> bool:
        return peer_id in self._peers

    def is_peer_connected(self, peer_id: str) -> bool:
        entry = self._peers.get(peer_id)
        return entry is not None and entry.state == "connected"

    def get_connected_peer_ids(self) -> list[str]:
        return [pid for pid, e in self._peers.items() if e.state == "connected"]

    def get_peer_connection(self, peer_id: str) -> RTCPeerConnectionLike | None:
        """The live peer connection for a peer, or ``None``. Escape hatch for power users."""
        entry = self._peers.get(peer_id)
        return entry.pc if entry else None

    # --- Renegotiation (media plane, §18.3) ---

    async def renegotiate(self, peer_id: str) -> None:
        """Run the perfect-negotiation offer path for a peer after a track change.

        aiortc has no ``negotiationneeded`` event, so the media plane calls this
        explicitly when tracks are added/removed. If the connection is mid-negotiation
        the request is deferred (``reneg_pending``) and flushed once signaling returns
        to ``stable``. The glare/rollback handling lives in the signaling handlers,
        which this offer reuses verbatim.
        """
        entry = self._peers.get(peer_id)
        if not entry:
            return
        pc, neg = entry.pc, entry.neg

        if neg.making_offer or pc.signaling_state != "stable":
            entry.reneg_pending = True
            return

        session_name = self._session.current
        if not session_name:
            return

        try:
            neg.making_offer = True
            offer = await pc.create_offer()
            if pc.signaling_state != "stable":
                entry.reneg_pending = True
                return
            await pc.set_local_description(offer)
            # aiortc bundles ICE into the SDP on set_local_description (no trickle),
            # so relay the gathered local description rather than the raw offer.
            local = pc.local_description or offer
            await self._send_signal("offer", "event", session_name, peer_id, {"sdp": local.sdp})
        except Exception:
            # Renegotiation retries on the next track change / stable transition.
            pass
        finally:
            neg.making_offer = False

    # --- Internals ---

    def _create_peer_connection(self, peer_id: str) -> RTCPeerConnectionLike:
        return create_peer_connection(
            peer_id=peer_id,
            connection=self._connection,
            session=self._session,
            rtc_options=self._rtc_options,
            peers=self._peers,
            update_peers=self._update_observable,
            remote_tracks=self.remote_tracks,
            renegotiate=self.renegotiate,
        )

    def _require_session(self) -> str:
        session_name = self._session.current
        if not session_name:
            raise RuntimeError("Not in a session. Call join() first.")
        return session_name

    async def _send_signal(
        self, method: str, kind: str, session: str, to: str, payload: Any = None
    ) -> None:
        await self._connection.send(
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

    def _update_observable(self) -> None:
        self.rtc_peers.set(
            [
                RTCPeerInfo(peer_id=pid, state=e.state, channels=list(e.channels.keys()))
                for pid, e in self._peers.items()
            ]
        )
