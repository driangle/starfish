from __future__ import annotations

from typing import TYPE_CHECKING, Any

from .client import Client
from .errors import ERR_STATE_INVALID_SUBSCRIPTION, create_error_frame
from .types import StarfishFrame

if TYPE_CHECKING:
    from .server import StarfishServer


def _string_list(value: Any) -> list[str]:
    """Extract a list of strings from an untrusted payload field, defaulting to []."""
    if not isinstance(value, list):
        return []
    return [v for v in value if isinstance(v, str)]


def _subscription_response(
    hub: StarfishServer, frame: StarfishFrame, method: str
) -> StarfishFrame:
    header = frame.get("header", {})
    return {
        "header": {
            "id": hub.id_gen.message_id(),
            "resource": "state",
            "method": method,
            "kind": "response",
            "session": header["session"],
            "replyTo": header.get("id", ""),
        },
        "payload": {"status": "ok"},
    }


def handle_state_subscribe(
    hub: StarfishServer, client: Client, frame: StarfishFrame
) -> None:
    header = frame.get("header", {})
    payload = frame.get("payload") or {}

    keys = _string_list(payload.get("keys"))
    prefixes = _string_list(payload.get("prefixes"))

    # At least one key or prefix must be present (§12.4).
    if not keys and not prefixes:
        client.send_frame(
            create_error_frame(
                hub.id_gen,
                header.get("id", ""),
                ERR_STATE_INVALID_SUBSCRIPTION,
                "state",
                "subscribe",
            )
        )
        return

    session = hub.get_session_for(client, header["session"])
    assert session is not None
    session.subscribe_state(client.id, keys, prefixes)

    client.send_frame(_subscription_response(hub, frame, "subscribe"))


def handle_state_unsubscribe(
    hub: StarfishServer, client: Client, frame: StarfishFrame
) -> None:
    header = frame.get("header", {})
    payload = frame.get("payload") or {}

    # Omitting both keys and prefixes clears all subscriptions. Idempotent (§12.4).
    session = hub.get_session_for(client, header["session"])
    assert session is not None
    session.unsubscribe_state(
        client.id,
        _string_list(payload.get("keys")),
        _string_list(payload.get("prefixes")),
    )

    client.send_frame(_subscription_response(hub, frame, "unsubscribe"))
