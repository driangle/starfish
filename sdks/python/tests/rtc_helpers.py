"""Shared fakes for RTC unit tests.

Mirror the ``*Like`` Protocol seams so the signaling / peer-connection /
orchestrator layers can be exercised without real aiortc peer connections.
"""

from __future__ import annotations

import inspect
from typing import Any

from starfish.rtc_types import SessionDescription
from starfish.types import StarfishFrame, StarfishHeader


class FakeDataChannel:
    def __init__(self, label: str, ready_state: str = "open", opts: dict[str, Any] | None = None):
        self.label = label
        self.ready_state = ready_state
        self.opts = opts or {}
        self.sent: list[str] = []
        self.closed = False
        self.onmessage: Any = None
        self.onclose: Any = None
        self.onopen: Any = None

    def send(self, data: str) -> None:
        self.sent.append(data)

    def close(self) -> None:
        self.closed = True

    # --- test triggers ---
    def trigger_message(self, data: str) -> None:
        if self.onmessage:
            self.onmessage(data)

    def trigger_close(self) -> None:
        self.ready_state = "closed"
        if self.onclose:
            self.onclose()


class FakePeerConnection:
    def __init__(self, ice_servers: list[Any] | None = None):
        self.ice_servers = ice_servers
        self.signaling_state = "stable"
        self.connection_state = "new"
        self.local_description: Any = None
        self.local_descriptions: list[Any] = []
        self.remote_descriptions: list[Any] = []
        self.ice_candidates: list[Any] = []
        self.closed = False
        self.data_channels: dict[str, FakeDataChannel] = {}
        self.on_connection_state_change: Any = None
        self.on_datachannel: Any = None
        self._add_ice_raises = False

    async def create_offer(self) -> SessionDescription:
        return SessionDescription(type="offer", sdp="mock-offer-sdp")

    async def create_answer(self) -> SessionDescription:
        return SessionDescription(type="answer", sdp="mock-answer-sdp")

    async def set_local_description(self, desc: Any) -> None:
        self.local_description = desc
        self.local_descriptions.append(desc)

    async def set_remote_description(self, desc: Any) -> None:
        self.remote_descriptions.append(desc)

    async def add_ice_candidate(self, candidate: Any) -> None:
        if self._add_ice_raises:
            raise RuntimeError("bad candidate")
        self.ice_candidates.append(candidate)

    def create_data_channel(
        self, label: str, opts: dict[str, Any] | None = None
    ) -> FakeDataChannel:
        dc = FakeDataChannel(label, opts=opts)
        self.data_channels[label] = dc
        return dc

    def close(self) -> None:
        self.closed = True

    # --- test triggers ---
    async def trigger_connection_state(self, state: str) -> None:
        self.connection_state = state
        cb = self.on_connection_state_change
        if cb:
            result = cb()
            if inspect.isawaitable(result):
                await result

    def trigger_datachannel(self, dc: FakeDataChannel) -> None:
        if self.on_datachannel:
            self.on_datachannel(dc)


class FakeConnection:
    def __init__(self, ice_servers: list[Any] | None = None):
        self.ice_servers = ice_servers
        self.sent: list[StarfishFrame] = []

    async def send(self, frame: StarfishFrame) -> None:
        self.sent.append(frame)


class FakeSession:
    def __init__(self, current: str | None = "show-abc"):
        self.current = current


def make_factory() -> tuple[Any, list[FakePeerConnection]]:
    created: list[FakePeerConnection] = []

    def factory(ice_servers: list[Any] | None = None) -> FakePeerConnection:
        pc = FakePeerConnection(ice_servers)
        created.append(pc)
        return pc

    return factory, created


def incoming(
    method: str, from_: str, payload: dict[str, Any] | None = None, session: str = "show-abc"
) -> StarfishFrame:
    return StarfishFrame(
        header=StarfishHeader(
            id=f"rtc_{method}",
            resource="rtc",
            method=method,
            kind="event",
            session=session,
            from_=from_,
        ),
        payload=payload,
    )
