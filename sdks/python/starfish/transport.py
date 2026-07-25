"""Transport selection: choose WebSocket vs RTC for an outgoing frame (spec §16).

Mirrors ``sdks/typescript/src/transport.ts``.
"""

from __future__ import annotations

from typing import Callable, Protocol, TypedDict

from .types import DeliveryOptions, StarfishFrame


class RTCState(Protocol):
    def is_peer_connected(self, peer_id: str) -> bool: ...
    def get_connected_peer_ids(self) -> list[str]: ...
    def get_topic_peers(self, topic: str) -> list[str]: ...


class _RTCStateAdapter:
    """Bridges the ``RTC`` orchestrator (plus a topic-peers resolver) to :class:`RTCState`."""

    def __init__(self, rtc: object, get_topic_peers: Callable[[str], list[str]]) -> None:
        self._rtc = rtc
        self._get_topic_peers = get_topic_peers

    def is_peer_connected(self, peer_id: str) -> bool:
        return self._rtc.is_peer_connected(peer_id)  # type: ignore[attr-defined]

    def get_connected_peer_ids(self) -> list[str]:
        return self._rtc.get_connected_peer_ids()  # type: ignore[attr-defined]

    def get_topic_peers(self, topic: str) -> list[str]:
        return self._get_topic_peers(topic)


def make_rtc_state(
    rtc: object | None, get_topic_peers: Callable[[str], list[str]] | None = None
) -> RTCState | None:
    """Build an :class:`RTCState` view, or ``None`` when RTC is disabled."""
    if rtc is None:
        return None
    return _RTCStateAdapter(rtc, get_topic_peers or (lambda _topic: []))


def rtc_channel_for_delivery(delivery: DeliveryOptions | None) -> str:
    """Unreliable delivery uses the lossy stream lane; everything else the control lane."""
    reliability = (delivery.reliability if delivery else None) or "reliable"
    return "starfish.stream" if reliability == "unreliable" else "starfish.control"


class TransportDecision(TypedDict, total=False):
    transport: str  # "ws" | "rtc"
    peers: list[str]  # present when transport == "rtc"


def select_transport(
    frame: StarfishFrame,
    delivery: DeliveryOptions | None,
    rtc_state: RTCState | None,
) -> TransportDecision:
    prefer = (delivery.prefer_transport if delivery else None) or "auto"

    if prefer == "ws":
        return {"transport": "ws"}
    if prefer == "rtc":
        return _select_rtc(frame, delivery, rtc_state)
    return _select_auto(frame, delivery, rtc_state)


def _select_rtc(
    frame: StarfishFrame,
    delivery: DeliveryOptions | None,
    rtc_state: RTCState | None,
) -> TransportDecision:
    peers = _resolve_available_peers(frame, rtc_state)
    if peers:
        return {"transport": "rtc", "peers": peers}

    if delivery is None or delivery.fallback is not False:
        return {"transport": "ws"}

    raise RuntimeError(
        "transport.unavailable: RTC transport is not available and fallback is disabled"
    )


def _select_auto(
    frame: StarfishFrame,
    delivery: DeliveryOptions | None,
    rtc_state: RTCState | None,
) -> TransportDecision:
    resource = frame.header.resource
    method = frame.header.method

    # data / session / presence / pool → always WS
    if resource in ("data", "session", "presence", "pool"):
        return {"transport": "ws"}

    if resource == "topic" and method == "publish":
        reliability = (delivery.reliability if delivery else None) or "reliable"
        if reliability == "reliable":
            return {"transport": "ws"}
        peers = _resolve_available_peers(frame, rtc_state)
        return {"transport": "rtc", "peers": peers} if peers else {"transport": "ws"}

    if resource == "message" and method == "send":
        # reliable and unreliable/latest both prefer RTC when a peer path exists.
        peers = _resolve_available_peers(frame, rtc_state)
        return {"transport": "rtc", "peers": peers} if peers else {"transport": "ws"}

    return {"transport": "ws"}


def _resolve_available_peers(frame: StarfishFrame, rtc_state: RTCState | None) -> list[str]:
    """Resolve connected peers from the topic subscription map (topic publish) or
    from ``header.to`` (direct messaging)."""
    if rtc_state is None:
        return []

    if frame.header.resource == "topic" and frame.header.method == "publish" and frame.header.topic:
        topic_peers = rtc_state.get_topic_peers(frame.header.topic)
        return [p for p in topic_peers if rtc_state.is_peer_connected(p)]

    to = frame.header.to
    targets = to if isinstance(to, list) else ([to] if to else [])
    return [p for p in targets if rtc_state.is_peer_connected(p)]
