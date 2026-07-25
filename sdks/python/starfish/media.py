"""Realtime media plane facade (mesh topology, spec §18, RFC 0001).

Mirrors ``sdks/typescript/src/media.ts``. Clients ``share`` a local
``MediaStreamTrack`` scoped to the whole session, a subset of peers, or a topic,
and receive remote tracks tagged ``RemoteStream(peer_id, topic, track)``.
Renegotiation and glare are handled by the RTC layer (§18.3).

This is a thin facade over :class:`MediaPublisher` (outbound) and
:class:`MediaReceiver` (inbound); it maps membership churn from ``rtc_peers`` to
both and routes control frames (``media.map``, ``topic/peers``).
"""

from __future__ import annotations

from typing import AsyncIterator, Callable

from .connection import Connection
from .emitter import Observable, Unsubscribe
from .media_publisher import MediaPublisher, Publication, resolve_scope
from .media_receiver import MediaReceiver
from .media_types import RemoteStream, ShareOptions
from .rtc import RTC
from .rtc_types import RTCPeerInfo
from .session import Session
from .topics import Topics
from .types import StarfishFrame


class Media:
    def __init__(self, rtc: RTC, session: Session, connection: Connection, topics: Topics) -> None:
        self._topics = topics
        self._publisher = MediaPublisher(rtc, session, connection)
        self._receiver = MediaReceiver(rtc)
        self._media_subscriptions: set[str] = set()
        self._connected_peers: set[str] = set()
        rtc.rtc_peers.subscribe(self._handle_peers_change)

    @property
    def remote(self) -> Observable[list[RemoteStream]]:
        """Reactive list of inbound remote streams."""
        return self._receiver.remote

    def share(self, track: object, options: ShareOptions | None = None) -> Publication:
        """Share a local track. Omit ``options`` (or both fields) to share to the session."""
        return self._publisher.share(track, resolve_scope(options))

    async def subscribe(self, topic: str) -> None:
        """Declare interest in a media topic. Reuses data-topic subscription authority (§18.3)."""
        await self._topics.subscribe(topic)
        self._media_subscriptions.add(topic)

    async def unsubscribe(self, topic: str) -> None:
        self._media_subscriptions.discard(topic)
        await self._topics.unsubscribe(topic)

    def streams(self) -> AsyncIterator[RemoteStream]:
        """Async iterator yielding :class:`RemoteStream` as remote media arrives."""
        return self._receiver.streams()

    def on(self, event: str, callback: Callable[[RemoteStream], None]) -> Unsubscribe:
        """Subscribe to ``"stream"`` / ``"streamended"`` events."""
        return self._receiver.on(event, callback)

    def get_peer_connection(self, peer_id: str) -> object | None:
        """The raw aiortc ``RTCPeerConnection`` for a peer. Escape hatch for power users."""
        return self._publisher._rtc.get_peer_connection(peer_id)

    def handle_frame(self, frame: StarfishFrame) -> None:
        """Handle control-plane frames relevant to media (``media.map``, ``topic/peers``)."""
        resource, method = frame.header.resource, frame.header.method
        if resource == "media" and method == "map":
            self._receiver.handle_media_map(frame)
        elif resource == "topic" and method == "peers" and frame.header.topic:
            subscribers = (frame.payload or {}).get("subscribers", []) or []
            self._publisher.set_topic_subscribers(frame.header.topic, subscribers)

    def _handle_peers_change(self, peers: list[RTCPeerInfo]) -> None:
        now = {p.peer_id for p in peers if p.state == "connected"}

        for peer_id in now:
            if peer_id not in self._connected_peers:
                self._publisher.on_peer_connected(peer_id)
        for peer_id in self._connected_peers:
            if peer_id not in now:
                self._publisher.on_peer_disconnected(peer_id)
                self._receiver.on_peer_disconnected(peer_id)

        self._connected_peers = now
