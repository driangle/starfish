from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any, Callable, Literal

from .rtc_types import RTCOptions


class ConnectionState(str, Enum):
    DISCONNECTED = "disconnected"
    CONNECTING = "connecting"
    CONNECTED = "connected"
    RECONNECTING = "reconnecting"


# The structured error codes a Starfish server can return on the data plane
# (spec 20.2). ``StarfishRequestError.code`` is a plain ``str`` (the SDK also
# raises its own client-side codes), but this alias names the known
# server-originated codes so consumers can branch on them:
#
#     except StarfishRequestError as err:
#         if err.code == "project.lockdown":
#             ...
#
# Provisioning (control-plane) errors are HTTP status codes, not these codes,
# and are never surfaced through ``StarfishRequestError``.
ServerErrorCode = Literal[
    "auth.required",
    "auth.failed",
    "project.forbidden",
    "project.not_found",
    "project.lockdown",
    "session.not_found",
    "session.ambiguous_instance",
    "client.not_found",
    "topic.invalid",
    "topic.not_subscribed",
    "transport.unavailable",
    "rtc.failed",
    "state.invalid_op",
    "state.conflict",
    "state.invalid_subscription",
    "pool.not_found",
    "pool.not_member",
    "pool.target_not_found",
    "pool.mode_mismatch",
    "pool.role_required",
    "pool.invalid_group",
    "pool.policy_not_found",
    "pool.policy_required",
    "payload.too_large",
    "protocol.invalid_frame",
    "protocol.unsupported_version",
    "internal_error",
]


@dataclass
class StarfishError:
    code: str
    message: str
    resource: str | None = None
    retry: bool = False
    details: Any = None


@dataclass
class DeliveryOptions:
    """Per-message delivery hints (spec §5).

    ``reliability="reliable"`` (the default) is connection-scoped: it gives
    in-order delivery over the connection's reliable lane, but frames in flight
    during a reconnect may be lost and are not retransmitted (spec §5.3).
    """

    reliability: Literal["reliable", "unreliable", "latest"] | None = None
    ordering: Literal["ordered", "unordered"] | None = None
    prefer_transport: Literal["ws", "rtc", "auto"] | None = None
    fallback: bool | None = None
    include_self: bool | None = None
    require_ack: bool | None = None


@dataclass
class HeaderOptions:
    delivery: DeliveryOptions | None = None
    priority: Literal["low", "normal", "high", "critical"] | None = None
    ttl: int | None = None
    exec_at: int | float | None = None
    meta: dict[str, Any] | None = None


@dataclass
class PublishOptions(HeaderOptions):
    """Options for a topic publish, adding retained-message support (§8.4).

    ``retain=True`` caches this message as the topic's last value and replays it
    to every future subscriber on subscribe. Publish with ``retain=True`` and a
    ``None`` payload to clear the retained value. A retained publish is always
    sent over WebSocket so the server can cache it, regardless of
    ``delivery.prefer_transport`` — the RTC stream channel retains nothing.
    """

    retain: bool = False


@dataclass
class StarfishHeader:
    id: str
    resource: str
    method: str
    kind: Literal["request", "response", "event"]
    v: int | None = None
    ts: int | None = None
    session: str | None = None
    from_: str | None = None
    to: str | list[str] | None = None
    topic: str | None = None
    reply_to: str | None = None
    # Transport a frame was delivered over ("ws" | "rtc"). This is a local,
    # receive-time annotation set on inbound RTC frames (see rtc_peer_connection)
    # so topic receivers can enforce §17 validation. It is never serialized onto
    # the wire and is absent on frames sent to the server.
    transport: str | None = None
    delivery: DeliveryOptions | None = None
    priority: Literal["low", "normal", "high", "critical"] | None = None
    ttl: int | None = None
    exec_at: int | float | None = None
    meta: dict[str, Any] | None = None
    # Retained (last-value) topic messages (§8.4). ``retain`` on an outbound
    # topic/publish asks the server to cache the message; ``retained`` is set by
    # the server on a delivered topic/message to mark it as a replayed cached
    # value rather than a live publish. Live messages never carry ``retained``.
    retain: bool | None = None
    retained: bool | None = None


@dataclass
class StarfishFrame:
    header: StarfishHeader
    payload: dict[str, Any] | None = None


@dataclass
class ReconnectOptions:
    enabled: bool = True
    max_retries: float = float("inf")
    base_delay: int = 1000
    max_delay: int = 30_000


@dataclass
class ClientIdentity:
    name: str | None = None
    role: str | None = None
    meta: dict[str, Any] | None = None


@dataclass
class AuthOptions:
    type: str = "none"
    token: str | None = None


@dataclass
class StarfishClientOptions:
    server: str
    ws_factory: Callable[..., Any] | None = None
    # The Project this connection is scoped to (spec 3.5). All sessions and pools
    # resolve within it. None means the reserved "default" Project. The effective
    # Project assigned by the server is available via StarfishClient.project.
    #
    # A Project id provisioned through the control-plane API is *declared* (it
    # owns matchmaking policies and may be locked down); one that has not is
    # *implicit* and behaves permissively, exactly as before (spec 3.5.2).
    project: str | None = None
    client: ClientIdentity | None = None
    auth: AuthOptions | None = None
    reconnect: ReconnectOptions | None = None
    rtc: RTCOptions | None = None


@dataclass
class EventFilter:
    resource: str | None = None
    method: str | None = None
    topic: str | None = None
    from_: str | None = None


# --- Serialization helpers ---


def _delivery_to_dict(d: DeliveryOptions) -> dict[str, Any]:
    result: dict[str, Any] = {}
    if d.reliability is not None:
        result["reliability"] = d.reliability
    if d.ordering is not None:
        result["ordering"] = d.ordering
    if d.prefer_transport is not None:
        result["preferTransport"] = d.prefer_transport
    if d.fallback is not None:
        result["fallback"] = d.fallback
    if d.include_self is not None:
        result["includeSelf"] = d.include_self
    if d.require_ack is not None:
        result["requireAck"] = d.require_ack
    return result


def _header_to_dict(h: StarfishHeader) -> dict[str, Any]:
    d: dict[str, Any] = {
        "id": h.id,
        "resource": h.resource,
        "method": h.method,
        "kind": h.kind,
    }
    if h.v is not None:
        d["v"] = h.v
    if h.ts is not None:
        d["ts"] = h.ts
    if h.session is not None:
        d["session"] = h.session
    if h.from_ is not None:
        d["from"] = h.from_
    if h.to is not None:
        d["to"] = h.to
    if h.topic is not None:
        d["topic"] = h.topic
    if h.reply_to is not None:
        d["replyTo"] = h.reply_to
    if h.delivery is not None:
        d["delivery"] = _delivery_to_dict(h.delivery)
    if h.priority is not None:
        d["priority"] = h.priority
    if h.ttl is not None:
        d["ttl"] = h.ttl
    if h.exec_at is not None:
        d["execAt"] = h.exec_at
    if h.meta is not None:
        d["meta"] = h.meta
    if h.retain is not None:
        d["retain"] = h.retain
    if h.retained is not None:
        d["retained"] = h.retained
    return d


def frame_to_dict(frame: StarfishFrame) -> dict[str, Any]:
    """Serialize a StarfishFrame to a JSON-compatible dict with protocol field names."""
    d: dict[str, Any] = {"header": _header_to_dict(frame.header)}
    if frame.payload is not None:
        d["payload"] = frame.payload
    return d


def _delivery_from_dict(d: dict[str, Any]) -> DeliveryOptions:
    return DeliveryOptions(
        reliability=d.get("reliability"),
        ordering=d.get("ordering"),
        prefer_transport=d.get("preferTransport"),
        fallback=d.get("fallback"),
        include_self=d.get("includeSelf"),
        require_ack=d.get("requireAck"),
    )


def _header_from_dict(d: dict[str, Any]) -> StarfishHeader:
    delivery_d = d.get("delivery")
    return StarfishHeader(
        id=d["id"],
        resource=d["resource"],
        method=d["method"],
        kind=d["kind"],
        v=d.get("v"),
        ts=d.get("ts"),
        session=d.get("session"),
        from_=d.get("from"),
        to=d.get("to"),
        topic=d.get("topic"),
        reply_to=d.get("replyTo"),
        delivery=_delivery_from_dict(delivery_d) if delivery_d else None,
        priority=d.get("priority"),
        ttl=d.get("ttl"),
        exec_at=d.get("execAt"),
        meta=d.get("meta"),
        retain=d.get("retain"),
        retained=d.get("retained"),
    )


def frame_from_dict(d: dict[str, Any]) -> StarfishFrame:
    """Deserialize a dict (from JSON) into a StarfishFrame."""
    return StarfishFrame(
        header=_header_from_dict(d["header"]),
        payload=d.get("payload"),
    )
