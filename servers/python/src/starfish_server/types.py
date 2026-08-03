from __future__ import annotations

from typing import Any, Literal, NotRequired, TypedDict


class StarfishHeader(TypedDict, total=False):
    id: str
    resource: str
    method: str
    kind: Literal["request", "response", "event"]
    execAt: int | float


class StarfishFrame(TypedDict):
    """A frame matching the Starfish wire format."""

    header: StarfishHeader
    payload: NotRequired[Any]


def parse_to(to: str | list[str] | None) -> list[str]:
    if to is None:
        return []
    if isinstance(to, str):
        return [to]
    return to


def include_self(frame: StarfishFrame) -> bool:
    delivery = frame.get("header", {}).get("delivery")
    if delivery is None:
        return False
    return delivery.get("includeSelf", False) is True


def require_ack(frame: StarfishFrame) -> bool:
    delivery = frame.get("header", {}).get("delivery")
    if delivery is None:
        return False
    return delivery.get("requireAck", False) is True
