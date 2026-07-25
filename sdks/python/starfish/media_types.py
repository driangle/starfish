"""Realtime media-plane types for the Python SDK (spec §18, RFC 0001).

Mirrors the TypeScript media type surface (``sdks/typescript/src/media-types.ts``),
adapted to ``aiortc``. Where the browser groups tracks into a ``MediaStream``, the
Python API is **track-centric**: clients ``share`` a single ``MediaStreamTrack``
(e.g. ``MediaPlayer.video``) and receive remote tracks as
:class:`RemoteStream` ``(peer_id, topic, track)``.

The ``*Like`` Protocol seams keep the media modules testable without a real
``aiortc`` stack while matching the shape aiortc's sender/track objects implement.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol, runtime_checkable


@runtime_checkable
class MediaStreamTrackLike(Protocol):
    """The subset of a media track the media plane depends on.

    aiortc's ``MediaStreamTrack`` satisfies this (``id``, ``kind``, ``stop``); an
    ``enabled`` attribute is toggled by :meth:`Publication.set_enabled` when present.
    """

    @property
    def id(self) -> str: ...

    @property
    def kind(self) -> str: ...

    def stop(self) -> None: ...


@runtime_checkable
class RTCRtpSenderLike(Protocol):
    """The subset of an RTP sender used to replace/detach an outgoing track.

    The aiortc adapter wraps ``RTCRtpSender`` (whose ``replaceTrack`` is
    synchronous) behind an ``async`` :meth:`replace_track` to match the browser API.
    """

    @property
    def track(self) -> Any: ...

    async def replace_track(self, track: Any) -> None: ...


@dataclass
class RemoteTrackEvent:
    """Internal event emitted by the RTC layer when a remote track arrives (§18.4)."""

    peer_id: str
    track: Any


@dataclass
class RemoteStream:
    """An inbound remote media track, tagged with its origin peer and topic (§18.4).

    ``topic`` is the media topic the track was shared on, or ``None`` for
    session/audience scope.
    """

    peer_id: str
    topic: str | None
    track: Any


@dataclass
class ShareOptions:
    """Options for :meth:`Media.share`.

    Omitting both ``to`` and ``topic`` shares to the whole session. ``simulcast`` is
    reserved for the future SFU topology and is a no-op in the mesh phase.
    """

    to: list[str] | None = None
    topic: str | None = None
    simulcast: Any = None
