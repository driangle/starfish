from __future__ import annotations

import json
from typing import TYPE_CHECKING

from .client import Client
from .errors import (
    ERR_PAYLOAD_TOO_LARGE,
    ERR_PROTOCOL_INVALID_FRAME,
    ERR_STATE_CONFLICT,
    ERR_STATE_INVALID_OP,
    create_error_frame,
)
from .limits import MAX_STATE_VALUE_SIZE
from .state_store import ConflictError
from .types import StarfishFrame

if TYPE_CHECKING:
    from .server import StarfishServer


def handle_state_set(hub: StarfishServer, client: Client, frame: StarfishFrame) -> None:
    header = frame.get("header", {})
    payload = frame.get("payload") or {}

    key = payload.get("key")
    scope = payload.get("scope")

    if not key or scope not in ("session", "self"):
        client.send_frame(
            create_error_frame(
                hub.id_gen,
                header.get("id", ""),
                ERR_PROTOCOL_INVALID_FRAME,
                "state",
                "set",
            )
        )
        return

    value = payload.get("value")
    value_size = len(json.dumps(value if value is not None else None))
    if value_size > MAX_STATE_VALUE_SIZE:
        client.send_frame(
            create_error_frame(
                hub.id_gen, header.get("id", ""), ERR_PAYLOAD_TOO_LARGE, "state", "set"
            )
        )
        return

    session_name = header["session"]
    session = hub.get_session_for(client, session_name)
    assert session is not None

    op = payload.get("op", "replace")
    expected_version = payload.get("expectedVersion")

    try:
        entry = session.state.apply(op, key, scope, client.id, value, expected_version)
    except ConflictError as e:
        client.send_frame(
            create_error_frame(
                hub.id_gen,
                header.get("id", ""),
                ERR_STATE_CONFLICT,
                "state",
                "set",
                {
                    "key": key,
                    "expectedVersion": expected_version,
                    "actualVersion": e.actual_version,
                    "currentValue": e.current_value,
                },
            )
        )
        return
    except (ValueError, Exception):
        client.send_frame(
            create_error_frame(
                hub.id_gen, header.get("id", ""), ERR_STATE_INVALID_OP, "state", "set"
            )
        )
        return

    client.send_frame(
        {
            "header": {
                "id": hub.id_gen.message_id(),
                "resource": "state",
                "method": "set",
                "kind": "response",
                "session": session_name,
                "replyTo": header.get("id", ""),
            },
            "payload": {
                "status": "ok",
                "key": key,
                "scope": scope,
                "value": entry.value,
                "version": entry.version,
            },
        }
    )

    # self-scoped values are private to the client and are never fanned out (§12.4).
    # Delivery of session-scoped changes is filtered by each connection's per-key
    # subscription set (§12.5).
    if scope == "session":
        session.broadcast_state_changed(
            {
                "header": {
                    "id": hub.id_gen.message_id(),
                    "resource": "state",
                    "method": "changed",
                    "kind": "event",
                    "session": session_name,
                },
                "payload": {
                    "key": key,
                    "scope": scope,
                    "op": op,
                    "value": entry.value,
                    "version": entry.version,
                    "updatedBy": client.id,
                },
            },
            key,
            exclude_id="",
        )


def handle_state_get(hub: StarfishServer, client: Client, frame: StarfishFrame) -> None:
    header = frame.get("header", {})
    payload = frame.get("payload") or {}

    key = payload.get("key")
    scope = payload.get("scope")

    if not key or scope not in ("session", "self"):
        client.send_frame(
            create_error_frame(
                hub.id_gen,
                header.get("id", ""),
                ERR_PROTOCOL_INVALID_FRAME,
                "state",
                "get",
            )
        )
        return

    session_name = header["session"]
    session = hub.get_session_for(client, session_name)
    assert session is not None

    entry = session.state.get(key, scope, client.id)

    client.send_frame(
        {
            "header": {
                "id": hub.id_gen.message_id(),
                "resource": "state",
                "method": "get",
                "kind": "response",
                "session": session_name,
                "replyTo": header.get("id", ""),
            },
            "payload": {
                "status": "ok",
                "key": key,
                "scope": scope,
                "value": entry.value,
                "version": entry.version,
            },
        }
    )
