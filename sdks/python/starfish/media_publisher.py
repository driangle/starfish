"""Outbound side of the media plane (spec §18).

Mirrors ``sdks/typescript/src/media-publisher.ts``, adapted to ``aiortc``. Owns
local publications, resolves declarative scope → target peers, attaches tracks
per peer, sends the ``media.map`` track↔topic tag, and re-applies publications as
membership changes. Scope resolution is declarative (:meth:`_resolve_targets`),
leaving room for a future SFU topology strategy.

The API is track-centric: each publication carries a single ``MediaStreamTrack``.
Because aiortc has no ``negotiationneeded`` event, every track add/remove schedules
an explicit :meth:`RTC.renegotiate` for the affected peer.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from typing import Any, Literal

from .connection import Connection
from .id import next_id
from .media_topic_registrar import TopicRegistrar
from .media_types import ShareOptions
from .rtc import RTC
from .session import Session
from .types import StarfishFrame, StarfishHeader

CONTROL_CHANNEL = "starfish.control"


@dataclass(frozen=True)
class ResolvedScope:
    """Declarative audience for a publication (spec §18.1)."""

    kind: Literal["session", "audience", "topic"]
    to: tuple[str, ...] = ()
    topic: str | None = None


def resolve_scope(opts: ShareOptions | None) -> ResolvedScope:
    """Translate public :class:`ShareOptions` into an internal :class:`ResolvedScope`."""
    if opts and opts.topic:
        return ResolvedScope(kind="topic", topic=opts.topic)
    if opts and opts.to:
        return ResolvedScope(kind="audience", to=tuple(opts.to))
    return ResolvedScope(kind="session")


@dataclass
class _PublicationState:
    id: str
    track: Any
    scope: ResolvedScope
    # peer_id → RTP sender (from pc.add_track), so tracks can be replaced/removed.
    senders: dict[str, Any] = field(default_factory=dict)
    # peer_id → the track id tagged for that peer (stable across replace_track).
    sender_track_ids: dict[str, str] = field(default_factory=dict)


class Publication:
    """A handle to a local track the client is sharing (spec §18.1)."""

    def __init__(self, publisher: MediaPublisher, state: _PublicationState) -> None:
        self._publisher = publisher
        self._state = state

    @property
    def id(self) -> str:
        return self._state.id

    def set_enabled(self, enabled: bool) -> None:
        """Mute/unmute by toggling ``enabled`` on the underlying track."""
        try:
            self._state.track.enabled = enabled
        except Exception:
            # Tracks that don't model `enabled` (some aiortc sources) ignore this.
            pass

    async def replace_track(self, track: Any) -> None:
        """Swap the outgoing track on every peer without re-sharing or renegotiating."""
        await self._publisher._replace_track(self._state, track)

    def stop(self) -> None:
        """Stop sharing: detach from all peers (renegotiates) and stop the track."""
        self._publisher._unshare(self._state)


class MediaPublisher:
    def __init__(self, rtc: RTC, session: Session, connection: Connection) -> None:
        self._rtc = rtc
        self._session = session
        self._connection = connection
        self._publications: dict[str, _PublicationState] = {}
        self._topic_subscribers: dict[str, set[str]] = {}
        self._registrar = TopicRegistrar(connection, session)

    def share(self, track: Any, scope: ResolvedScope) -> Publication:
        pub = _PublicationState(id=next_id("pub"), track=track, scope=scope)
        self._publications[pub.id] = pub

        # Register publisher interest so the server delivers the topic/peers map to
        # us even though we don't subscribe to our own topic (§17.2 / §18.3).
        if scope.kind == "topic" and scope.topic:
            self._registrar.add(scope.topic)

        for peer_id in self._resolve_targets(scope):
            self._apply_to_peer(pub, peer_id)

        # Audience peers we aren't connected to yet: open a pc best-effort; the churn
        # handler adds the track once the connection is established.
        if scope.kind == "audience":
            for peer_id in scope.to:
                if not self._rtc.has_peer(peer_id):
                    self._spawn(self._rtc.connect(peer_id))

        return Publication(self, pub)

    def set_topic_subscribers(self, topic: str, subscribers: list[str]) -> None:
        """A topic's subscriber set changed (``topic/peers``): reconcile topic publications."""
        self._topic_subscribers[topic] = set(subscribers)
        for pub in self._publications.values():
            if pub.scope.kind == "topic" and pub.scope.topic == topic:
                self._reconcile(pub)

    def on_peer_connected(self, peer_id: str) -> None:
        for pub in self._publications.values():
            targets = set(self._resolve_targets(pub.scope))
            if peer_id in targets and peer_id not in pub.senders:
                self._apply_to_peer(pub, peer_id)

    def on_peer_disconnected(self, peer_id: str) -> None:
        for pub in self._publications.values():
            pub.senders.pop(peer_id, None)
            pub.sender_track_ids.pop(peer_id, None)

    # --- Internals ---

    async def _replace_track(self, pub: _PublicationState, track: Any) -> None:
        for sender in pub.senders.values():
            await sender.replace_track(track)
        pub.track = track

    def _unshare(self, pub: _PublicationState) -> None:
        for peer_id in list(pub.senders.keys()):
            self._remove_from_peer(pub, peer_id)
        try:
            pub.track.stop()
        except Exception:
            pass
        self._publications.pop(pub.id, None)
        # Withdraw publisher interest once the last publication on the topic stops,
        # and drop the now-irrelevant cached subscriber set (§17.2).
        if pub.scope.kind == "topic" and pub.scope.topic:
            if self._registrar.remove(pub.scope.topic):
                self._topic_subscribers.pop(pub.scope.topic, None)

    def _resolve_targets(self, scope: ResolvedScope) -> list[str]:
        if scope.kind == "session":
            return self._rtc.get_connected_peer_ids()
        if scope.kind == "audience":
            return [p for p in scope.to if self._rtc.is_peer_connected(p)]
        # topic
        subscribers = self._topic_subscribers.get(scope.topic or "")
        if not subscribers:
            return []
        return [p for p in subscribers if self._rtc.is_peer_connected(p)]

    def _reconcile(self, pub: _PublicationState) -> None:
        desired = set(self._resolve_targets(pub.scope))
        for peer_id in desired:
            if peer_id not in pub.senders:
                self._apply_to_peer(pub, peer_id)
        for peer_id in list(pub.senders.keys()):
            if peer_id not in desired:
                self._remove_from_peer(pub, peer_id)

    def _apply_to_peer(self, pub: _PublicationState, peer_id: str) -> None:
        pc = self._rtc.get_peer_connection(peer_id)
        if pc is None or peer_id in pub.senders:
            return
        sender = pc.add_track(pub.track)
        pub.senders[peer_id] = sender
        pub.sender_track_ids[peer_id] = pub.track.id
        self._send_media_map(peer_id)
        self._spawn(self._rtc.renegotiate(peer_id))

    def _remove_from_peer(self, pub: _PublicationState, peer_id: str) -> None:
        sender = pub.senders.pop(peer_id, None)
        pub.sender_track_ids.pop(peer_id, None)
        if sender is None:
            return
        pc = self._rtc.get_peer_connection(peer_id)
        if pc is not None:
            pc.remove_track(sender)
        self._send_media_map(peer_id)
        self._spawn(self._rtc.renegotiate(peer_id))

    def _send_media_map(self, peer_id: str) -> None:
        """Send the current track↔topic map for everything shared with ``peer_id`` (§18.4)."""
        tracks: list[dict[str, Any]] = []
        for pub in self._publications.values():
            if peer_id in pub.senders:
                tracks.append(
                    {
                        "trackId": pub.sender_track_ids[peer_id],
                        "topic": pub.scope.topic if pub.scope.kind == "topic" else None,
                    }
                )

        session_name = self._session.current
        if not session_name:
            return

        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("media"),
                resource="media",
                method="map",
                kind="event",
                session=session_name,
                from_=self._connection.client_id,
                to=peer_id,
            ),
            payload={"tracks": tracks},
        )

        try:
            self._rtc.send_to_peer(peer_id, CONTROL_CHANNEL, frame)
        except Exception:
            # Control channel not open yet; the map re-sends on the next track change.
            pass

    @staticmethod
    def _spawn(coro: Any) -> None:
        """Fire-and-forget a coroutine, tolerating the absence of a running loop."""
        try:
            asyncio.ensure_future(coro)
        except RuntimeError:
            # No running event loop (e.g. a synchronous unit-test context).
            if hasattr(coro, "close"):
                coro.close()
