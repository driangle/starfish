"""RTC peer-connection lifecycle and data channels (spec §14–15).

Mirrors ``sdks/typescript/src/rtc-peer-connection.ts``, adapted to ``aiortc``.

aiortc exposes a camelCase, pyee-event API and does **not** trickle ICE
(candidates are bundled into the SDP during ``setLocalDescription``). The thin
``_AiortcPeerConnection`` / ``_AiortcDataChannel`` adapters translate that into the
snake-case ``*Like`` Protocol the signaling layer (slice ``01kycmekq``) expects.
"""

from __future__ import annotations

import asyncio
import inspect
from typing import Any, Callable

from .connection import Connection
from .emitter import EventStream
from .id import next_id
from .limits import MAX_RTC_CONTROL_SIZE, MAX_RTC_STREAM_SIZE
from .rtc_types import (
    PeerEntry,
    RTCDataChannelLike,
    RTCPeerConnectionLike,
)
from .session import Session
from .types import StarfishFrame, StarfishHeader

# Logical channel name -> (wire label, aiortc createDataChannel kwargs). Mirrors
# the spec's DataChannel configs (§15).
CHANNEL_CONFIGS: dict[str, dict[str, Any]] = {
    "control": {"label": "starfish.control", "opts": {"ordered": True}},
    "stream": {"label": "starfish.stream", "opts": {"ordered": False, "maxRetransmits": 0}},
    "state": {"label": "starfish.state", "opts": {"ordered": True}},
}

# Per-channel payload size limits, keyed by wire label.
CHANNEL_SIZE_LIMITS: dict[str, int] = {
    "starfish.control": MAX_RTC_CONTROL_SIZE,
    "starfish.stream": MAX_RTC_STREAM_SIZE,
    "starfish.state": MAX_RTC_CONTROL_SIZE,
}


async def _maybe_await(cb: Callable[[], Any] | None) -> None:
    """Invoke ``cb`` if set, awaiting the result when it is awaitable."""
    if cb is None:
        return
    result = cb()
    if inspect.isawaitable(result):
        await result


# --- aiortc adapters ---


class _AiortcRtpSender:
    """Adapts an aiortc ``RTCRtpSender`` to the ``RTCRtpSenderLike`` seam.

    aiortc's ``replaceTrack`` is synchronous; it is wrapped in an ``async`` method
    so the media plane can ``await`` it uniformly (browser ``replaceTrack`` returns
    a Promise).
    """

    def __init__(self, sender: Any) -> None:
        self._sender = sender

    @property
    def track(self) -> Any:
        return self._sender.track

    async def replace_track(self, track: Any) -> None:
        self._sender.replaceTrack(track)


class _AiortcDataChannel:
    """Adapts an aiortc ``RTCDataChannel`` to the ``RTCDataChannelLike`` seam."""

    def __init__(self, dc: Any) -> None:
        self._dc = dc
        self.onmessage: Callable[[Any], None] | None = None
        self.onclose: Callable[[], None] | None = None
        self.onopen: Callable[[], None] | None = None

        @dc.on("message")
        def _on_message(message: Any) -> None:
            if self.onmessage:
                self.onmessage(message)

        @dc.on("open")
        def _on_open() -> None:
            if self.onopen:
                self.onopen()

        @dc.on("close")
        def _on_close() -> None:
            if self.onclose:
                self.onclose()

    @property
    def label(self) -> str:
        return self._dc.label

    @property
    def ready_state(self) -> str:
        return self._dc.readyState

    def send(self, data: str) -> None:
        self._dc.send(data)

    def close(self) -> None:
        self._dc.close()


class _AiortcPeerConnection:
    """Adapts an aiortc ``RTCPeerConnection`` to the ``RTCPeerConnectionLike`` seam.

    Starfish-specific lifecycle wiring (state change / incoming data channel) is
    attached by :func:`create_peer_connection` via the settable callbacks below.
    """

    def __init__(self, ice_servers: list[Any] | None = None) -> None:
        from aiortc import RTCConfiguration, RTCIceServer, RTCPeerConnection

        if ice_servers:
            config = RTCConfiguration(iceServers=[RTCIceServer(**s) for s in ice_servers])
            self._pc = RTCPeerConnection(configuration=config)
        else:
            self._pc = RTCPeerConnection()

        self.on_connection_state_change: Callable[[], Any] | None = None
        self.on_signaling_state_change: Callable[[], Any] | None = None
        self.on_datachannel: Callable[[RTCDataChannelLike], None] | None = None
        self.on_track: Callable[[Any], None] | None = None

        @self._pc.on("connectionstatechange")
        async def _on_state() -> None:
            await _maybe_await(self.on_connection_state_change)

        @self._pc.on("signalingstatechange")
        async def _on_signaling() -> None:
            await _maybe_await(self.on_signaling_state_change)

        @self._pc.on("datachannel")
        def _on_datachannel(channel: Any) -> None:
            if self.on_datachannel:
                self.on_datachannel(_AiortcDataChannel(channel))

        @self._pc.on("track")
        def _on_track(track: Any) -> None:
            if self.on_track:
                self.on_track(track)

    @property
    def signaling_state(self) -> str:
        return self._pc.signalingState

    @property
    def connection_state(self) -> str:
        return self._pc.connectionState

    @property
    def local_description(self) -> Any:
        # After setLocalDescription, aiortc has gathered ICE and bundled the
        # candidates into this SDP (it does not trickle). This is the SDP to relay.
        return self._pc.localDescription

    async def create_offer(self) -> Any:
        return await self._pc.createOffer()

    async def create_answer(self) -> Any:
        return await self._pc.createAnswer()

    async def set_local_description(self, desc: Any) -> None:
        await self._pc.setLocalDescription(self._to_aiortc_desc(desc))

    async def set_remote_description(self, desc: Any) -> None:
        await self._pc.setRemoteDescription(self._to_aiortc_desc(desc))

    async def add_ice_candidate(self, candidate: Any) -> None:
        await self._pc.addIceCandidate(self._to_aiortc_candidate(candidate))

    def create_data_channel(
        self, label: str, opts: dict[str, Any] | None = None
    ) -> RTCDataChannelLike:
        dc = self._pc.createDataChannel(label, **(opts or {}))
        return _AiortcDataChannel(dc)

    def add_track(self, track: Any) -> Any:
        return _AiortcRtpSender(self._pc.addTrack(track))

    def remove_track(self, sender: Any) -> None:
        # aiortc has no removeTrack; detach the outgoing track so no media flows.
        # The media plane renegotiates afterward to update the SDP. Unwrap the
        # adapter to reach the native sender.
        native = getattr(sender, "_sender", sender)
        native.replaceTrack(None)

    def close(self) -> None:
        # aiortc's close() is a coroutine; fire-and-forget to keep the sync
        # close() semantics the signaling/orchestrator layers expect.
        try:
            asyncio.ensure_future(self._pc.close())
        except RuntimeError:
            pass  # no running loop (e.g. teardown) — nothing to schedule

    @staticmethod
    def _to_aiortc_desc(desc: Any) -> Any:
        from aiortc import RTCSessionDescription

        if isinstance(desc, RTCSessionDescription):
            return desc
        return RTCSessionDescription(sdp=desc.sdp, type=desc.type)

    @staticmethod
    def _to_aiortc_candidate(candidate: Any) -> Any:
        from aiortc import RTCIceCandidate
        from aiortc.sdp import candidate_from_sdp

        if candidate is None or isinstance(candidate, RTCIceCandidate):
            return candidate
        sdp = candidate.get("candidate", "")
        if sdp.startswith("candidate:"):
            sdp = sdp[len("candidate:") :]
        ice = candidate_from_sdp(sdp)
        ice.sdpMid = candidate.get("sdpMid")
        ice.sdpMLineIndex = candidate.get("sdpMLineIndex")
        return ice


def default_aiortc_factory(ice_servers: list[Any] | None = None) -> RTCPeerConnectionLike:
    """Built-in factory that produces an aiortc-backed peer connection."""
    return _AiortcPeerConnection(ice_servers)


# --- Starfish lifecycle wiring ---


async def _send(
    connection: Connection, method: str, session: str, to: str, payload: Any = None
) -> None:
    await connection.send(
        StarfishFrame(
            header=StarfishHeader(
                id=next_id("rtc"),
                resource="rtc",
                method=method,
                kind="event",
                session=session,
                to=to,
            ),
            payload=payload,
        )
    )


def create_peer_connection(
    *,
    peer_id: str,
    connection: Connection,
    session: Session,
    rtc_options: Any,
    peers: dict[str, PeerEntry],
    update_peers: Callable[[], None],
    remote_tracks: EventStream[Any] | None = None,
    renegotiate: Callable[[str], Any] | None = None,
) -> RTCPeerConnectionLike:
    """Create a peer connection and attach the starfish lifecycle handlers.

    Mirrors the ``onconnectionstatechange`` path in ``rtc-peer-connection.ts``:
    a ``connected`` transition marks the peer and emits a ``connected`` event;
    ``failed``/``closed``/``disconnected`` tears the peer down (and emits a
    ``disconnected`` event on failure).

    The media plane (§18) additionally wires inbound tracks onto ``remote_tracks``
    and flushes a pending renegotiation when signaling returns to ``stable`` —
    aiortc has no ``negotiationneeded`` event, so track changes drive renegotiation
    explicitly via ``renegotiate``.
    """
    factory = rtc_options.factory or default_aiortc_factory
    ice_servers = connection.ice_servers or rtc_options.ice_servers
    pc = factory(ice_servers=ice_servers)

    if remote_tracks is not None:

        def on_track(track: Any) -> None:
            from .media_types import RemoteTrackEvent

            remote_tracks.emit(RemoteTrackEvent(peer_id=peer_id, track=track))

        pc.on_track = on_track  # type: ignore[attr-defined]

    if renegotiate is not None:

        async def on_signaling_change() -> None:
            entry = peers.get(peer_id)
            if not entry:
                return
            if pc.signaling_state == "stable" and entry.reneg_pending:
                entry.reneg_pending = False
                await renegotiate(peer_id)

        pc.on_signaling_state_change = on_signaling_change  # type: ignore[attr-defined]

    async def on_state_change() -> None:
        entry = peers.get(peer_id)
        if not entry:
            return

        state = pc.connection_state  # type: ignore[attr-defined]
        session_name = session.current

        if state == "connected":
            entry.state = "connected"
            update_peers()
            if session_name:
                await _send(connection, "connected", session_name, peer_id)
        elif state == "failed":
            entry.state = "failed"
            update_peers()
            if session_name:
                await _send(
                    connection, "disconnected", session_name, peer_id, {"reason": "ice_failed"}
                )
            pc.close()
            peers.pop(peer_id, None)
            update_peers()
        elif state in ("disconnected", "closed"):
            pc.close()
            peers.pop(peer_id, None)
            update_peers()

    pc.on_connection_state_change = on_state_change  # type: ignore[attr-defined]
    return pc


def setup_data_channel(
    *,
    peer_id: str,
    dc: RTCDataChannelLike,
    peers: dict[str, PeerEntry],
    frames: EventStream[StarfishFrame],
) -> None:
    """Wire an inbound-frame handler and cleanup onto a data channel.

    Mirrors ``setupDataChannel`` in ``rtc-peer-connection.ts``: oversized frames
    (per :data:`CHANNEL_SIZE_LIMITS`) are dropped; valid frames are parsed and
    emitted on ``frames``.
    """
    import json

    def on_message(message: Any) -> None:
        data = message if isinstance(message, str) else str(message)
        limit = CHANNEL_SIZE_LIMITS.get(dc.label, MAX_RTC_CONTROL_SIZE)
        if len(data.encode("utf-8")) > limit:
            return
        from .types import frame_from_dict

        frame = frame_from_dict(json.loads(data))
        # Tag the transport locally so topic receivers can enforce §17 validation.
        # Never serialized onto the wire (see StarfishHeader.transport).
        frame.header.transport = "rtc"
        frames.emit(frame)

    def on_close() -> None:
        entry = peers.get(peer_id)
        if entry:
            entry.channels.pop(dc.label, None)

    dc.onmessage = on_message  # type: ignore[attr-defined]
    dc.onclose = on_close  # type: ignore[attr-defined]
