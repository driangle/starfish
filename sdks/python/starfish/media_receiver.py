"""Inbound side of the media plane (spec §18.4).

Mirrors ``sdks/typescript/src/media-receiver.ts``, adapted to ``aiortc``. Surfaces
remote tracks as :class:`RemoteStream` ``(peer_id, topic, track)``, tags them from
``media.map`` (which may arrive before or after the track — eventual consistency),
and exposes an event API (``stream``/``streamended``), a reactive ``remote``
observable, and an async iterator :meth:`streams`.

Tracks are correlated by ``track.id``: aiortc preserves the publisher's track id in
the SDP ``msid``, so the id observed on the inbound track matches the id the
publisher advertised in ``media.map``.
"""

from __future__ import annotations

import asyncio
from typing import AsyncIterator, Callable

from .emitter import EventStream, Observable, Unsubscribe
from .media_types import RemoteStream, RemoteTrackEvent
from .rtc import RTC
from .types import StarfishFrame


def _key(peer_id: str, track_id: str) -> str:
    return f"{peer_id}::{track_id}"


class MediaReceiver:
    def __init__(self, rtc: RTC) -> None:
        # peer_id → track_id → topic (from inbound media.map).
        self._track_topics: dict[str, dict[str, str | None]] = {}
        # "{peer_id}::{track_id}" → RemoteStream.
        self._remote: dict[str, RemoteStream] = {}
        # Live async-iterator queues fed on every new remote track.
        self._queues: set[asyncio.Queue[RemoteStream]] = set()

        self.remote: Observable[list[RemoteStream]] = Observable([])
        self._stream_events: EventStream[RemoteStream] = EventStream()
        self._ended_events: EventStream[RemoteStream] = EventStream()

        rtc.remote_tracks.subscribe(self._handle_remote_track)

    def on(self, event: str, callback: Callable[[RemoteStream], None]) -> Unsubscribe:
        """Subscribe to ``"stream"`` (new remote track) or ``"streamended"`` events."""
        if event == "stream":
            return self._stream_events.subscribe(callback)
        return self._ended_events.subscribe(callback)

    async def streams(self) -> AsyncIterator[RemoteStream]:
        """Async iterator yielding remote streams: those already known, then new ones."""
        queue: asyncio.Queue[RemoteStream] = asyncio.Queue()
        for remote_stream in list(self._remote.values()):
            queue.put_nowait(remote_stream)
        self._queues.add(queue)
        try:
            while True:
                yield await queue.get()
        finally:
            self._queues.discard(queue)

    def handle_media_map(self, frame: StarfishFrame) -> None:
        """Apply a ``media.map`` control frame: record tags and retag surfaced streams."""
        peer_id = frame.header.from_
        if not peer_id:
            return

        tracks = (frame.payload or {}).get("tracks", []) or []
        topics = self._track_topics.setdefault(peer_id, {})

        for entry in tracks:
            track_id = entry.get("trackId")
            if not track_id:
                continue
            topic = entry.get("topic")
            topics[track_id] = topic

            remote_stream = self._remote.get(_key(peer_id, track_id))
            if remote_stream and remote_stream.topic != topic:
                remote_stream.topic = topic
                self._emit()

    def on_peer_disconnected(self, peer_id: str) -> None:
        for k in list(self._remote.keys()):
            remote_stream = self._remote[k]
            if remote_stream.peer_id == peer_id:
                del self._remote[k]
                self._ended_events.emit(remote_stream)
        self._track_topics.pop(peer_id, None)
        self._emit()

    # --- Internals ---

    def _handle_remote_track(self, ev: RemoteTrackEvent) -> None:
        track = ev.track
        k = _key(ev.peer_id, track.id)
        if k in self._remote:
            return  # already surfaced

        topic = self._track_topics.get(ev.peer_id, {}).get(track.id)
        remote_stream = RemoteStream(peer_id=ev.peer_id, topic=topic, track=track)
        self._remote[k] = remote_stream

        self._wire_ended(track, lambda: self._remove_remote(k))

        self._emit()
        self._stream_events.emit(remote_stream)
        for queue in self._queues:
            queue.put_nowait(remote_stream)

    def _remove_remote(self, k: str) -> None:
        remote_stream = self._remote.pop(k, None)
        if remote_stream is None:
            return
        self._emit()
        self._ended_events.emit(remote_stream)

    def _emit(self) -> None:
        self.remote.set(list(self._remote.values()))

    @staticmethod
    def _wire_ended(track: object, callback: Callable[[], None]) -> None:
        """Fire ``callback`` when the track ends.

        Real aiortc tracks are event emitters (``.on("ended", …)``); the test fakes
        and browser-shaped tracks expose an ``onended`` attribute instead.
        """
        on = getattr(track, "on", None)
        if callable(on):
            on("ended", callback)
        else:
            try:
                track.onended = callback  # type: ignore[attr-defined]
            except Exception:
                pass
