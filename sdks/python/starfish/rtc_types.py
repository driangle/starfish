"""WebRTC transport types for the Python SDK.

Mirrors the TypeScript RTC type surface (``sdks/typescript/src/rtc-types.ts``).
The ``*Like`` Protocol seams let the signaling layer be unit-tested without a real
``aiortc`` peer connection, while matching the shape the aiortc adapter (slice
``01kycmekr``) implements.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable, Literal, Protocol, runtime_checkable

RTCPeerState = Literal["connecting", "connected", "disconnected", "failed"]


@runtime_checkable
class RTCSessionDescriptionLike(Protocol):
    type: str
    sdp: str


@dataclass
class SessionDescription:
    """Transport-neutral SDP description. The aiortc adapter (slice 2) converts
    this into aiortc's native ``RTCSessionDescription`` before applying it."""

    type: str
    sdp: str


@runtime_checkable
class RTCDataChannelLike(Protocol):
    @property
    def label(self) -> str: ...

    @property
    def ready_state(self) -> str: ...

    def send(self, data: str) -> None: ...

    def close(self) -> None: ...


@runtime_checkable
class RTCPeerConnectionLike(Protocol):
    """The subset of a peer connection the signaling handlers depend on.

    Both the real aiortc adapter (slice ``01kycmekr``) and the test fakes satisfy
    this Protocol. Methods are async to match aiortc's coroutine API.
    """

    @property
    def signaling_state(self) -> str: ...

    @property
    def local_description(self) -> RTCSessionDescriptionLike | None: ...

    async def create_offer(self) -> RTCSessionDescriptionLike: ...

    async def create_answer(self) -> RTCSessionDescriptionLike: ...

    async def set_local_description(self, desc: Any) -> None: ...

    async def set_remote_description(self, desc: Any) -> None: ...

    async def add_ice_candidate(self, candidate: Any) -> None: ...

    def add_track(self, track: Any) -> Any:
        """Attach a local media track and return the RTP sender. Media plane (§18)."""
        ...

    def remove_track(self, sender: Any) -> None:
        """Detach a previously added track by its sender. Media plane (§18)."""
        ...

    def close(self) -> None: ...


# Factory that produces a peer connection, optionally configured with ICE servers.
RTCPeerConnectionFactory = Callable[..., RTCPeerConnectionLike]


@dataclass
class RTCOptions:
    """RTC configuration supplied on the client to enable the WebRTC data-plane.

    ``factory`` defaults to the built-in aiortc factory (resolved lazily so aiortc
    is only imported when RTC is used). Pass a custom factory to inject a fake in
    tests or an alternative WebRTC backend.
    """

    factory: RTCPeerConnectionFactory | None = None
    ice_servers: list[Any] | None = None


@dataclass
class NegotiationState:
    """Perfect-negotiation state (spec §18.3).

    The ``polite`` peer yields on an offer collision; by convention the connection
    initiator is impolite.
    """

    polite: bool
    making_offer: bool = False
    ignore_offer: bool = False
    is_setting_remote_answer_pending: bool = False


def new_negotiation_state(is_initiator: bool) -> NegotiationState:
    """Fresh negotiation state. The initiator is impolite (``polite=False``)."""
    return NegotiationState(polite=not is_initiator)


@dataclass
class RTCPeerInfo:
    """Public snapshot of a peer's RTC state, exposed via observables (slice 2)."""

    peer_id: str
    state: RTCPeerState
    channels: list[str]


@dataclass
class PeerEntry:
    """Internal bookkeeping for a single RTC peer connection."""

    pc: RTCPeerConnectionLike
    requested_channels: list[str]
    state: RTCPeerState
    is_initiator: bool
    neg: NegotiationState
    channels: dict[str, RTCDataChannelLike] = field(default_factory=dict)
    # Set when a renegotiation is requested while the connection is mid-negotiation;
    # flushed once signaling returns to ``stable`` (aiortc has no negotiationneeded).
    reneg_pending: bool = False
