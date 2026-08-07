from __future__ import annotations

from typing import TYPE_CHECKING

from .client import Client
from .errors import ERR_TOPIC_INVALID, ERR_TOPIC_NOT_SUBSCRIBED, create_error_frame
from .limits import MAX_TOPIC_NAME_LENGTH
from .types import StarfishFrame

if TYPE_CHECKING:
    from .server import StarfishServer


def _validate_topic(
    hub: StarfishServer, client: Client, frame: StarfishFrame
) -> str | None:
    header = frame.get("header", {})
    topic = header.get("topic")
    if not topic or not isinstance(topic, str) or len(topic) > MAX_TOPIC_NAME_LENGTH:
        client.send_frame(
            create_error_frame(
                hub.id_gen,
                header.get("id", ""),
                ERR_TOPIC_INVALID,
                "topic",
                header.get("method"),
            )
        )
        return None
    return topic


def handle_topic_subscribe(
    hub: StarfishServer, client: Client, frame: StarfishFrame
) -> None:
    topic = _validate_topic(hub, client, frame)
    if topic is None:
        return

    header = frame.get("header", {})
    session_name = header["session"]
    session = hub.get_session_for(client, session_name)
    assert session is not None

    session.subscribe(topic, client)

    if session_name not in client.topics:
        client.topics[session_name] = set()
    client.topics[session_name].add(topic)

    client.send_frame(
        {
            "header": {
                "id": hub.id_gen.message_id(),
                "resource": "topic",
                "method": "subscribe",
                "kind": "response",
                "session": session_name,
                "topic": topic,
                "replyTo": header.get("id", ""),
            },
            "payload": {"status": "ok"},
        }
    )

    # If the topic has a retained value, deliver it immediately after the
    # subscribe response as a topic/message with header.retained: true, preserving
    # the original publisher's `from` (§8.4).
    retained = session.get_retained(topic)
    if retained is not None:
        client.send_frame(
            {
                "header": {
                    "id": hub.id_gen.message_id(),
                    "resource": "topic",
                    "method": "message",
                    "kind": "event",
                    "session": session_name,
                    "topic": topic,
                    "from": retained.from_,
                    "retained": True,
                },
                "payload": retained.payload,
            }
        )

    _send_topic_peers(hub, session, topic)


def handle_topic_unsubscribe(
    hub: StarfishServer, client: Client, frame: StarfishFrame
) -> None:
    topic = _validate_topic(hub, client, frame)
    if topic is None:
        return

    header = frame.get("header", {})
    session_name = header["session"]
    session = hub.get_session_for(client, session_name)
    assert session is not None

    # Unsubscribing from a topic the client never subscribed to is an error.
    session_topics = client.topics.get(session_name)
    if not session_topics or topic not in session_topics:
        client.send_frame(
            create_error_frame(
                hub.id_gen,
                header.get("id", ""),
                ERR_TOPIC_NOT_SUBSCRIBED,
                "topic",
                "unsubscribe",
            )
        )
        return

    session.unsubscribe(topic, client.id)

    session_topics.discard(topic)
    if not session_topics:
        del client.topics[session_name]

    client.send_frame(
        {
            "header": {
                "id": hub.id_gen.message_id(),
                "resource": "topic",
                "method": "unsubscribe",
                "kind": "response",
                "session": session_name,
                "topic": topic,
                "replyTo": header.get("id", ""),
            },
            "payload": {"status": "ok"},
        }
    )

    _send_topic_peers(hub, session, topic)


def handle_topic_register(
    hub: StarfishServer, client: Client, frame: StarfishFrame
) -> None:
    """Record the client as a publisher for a topic (§17.2) and immediately deliver
    the current subscriber map so it can start sending without subscribing."""
    topic = _validate_topic(hub, client, frame)
    if topic is None:
        return

    header = frame.get("header", {})
    session_name = header["session"]
    session = hub.get_session_for(client, session_name)
    assert session is not None

    session.register(topic, client)

    _send_topic_peers(hub, session, topic)


def handle_topic_unregister(
    hub: StarfishServer, client: Client, frame: StarfishFrame
) -> None:
    """Withdraw the client's publisher interest for a topic. Idempotent: withdrawing
    interest never held is not an error (unlike topic/unsubscribe)."""
    topic = _validate_topic(hub, client, frame)
    if topic is None:
        return

    header = frame.get("header", {})
    session_name = header["session"]
    session = hub.get_session_for(client, session_name)
    assert session is not None

    session.unregister(topic, client.id)


def handle_topic_publish(
    hub: StarfishServer, client: Client, frame: StarfishFrame
) -> None:
    topic = _validate_topic(hub, client, frame)
    if topic is None:
        return

    header = frame.get("header", {})
    session_name = header["session"]
    session = hub.get_session_for(client, session_name)
    assert session is not None

    # Retention (§8.4) is orthogonal to live delivery: cache (or clear, on a null
    # payload) before fanning out, then deliver to current subscribers as usual.
    if header.get("retain") is True:
        payload = frame.get("payload")
        if payload is None:
            session.clear_retained(topic)
        else:
            session.set_retained(topic, payload, client.id)

    subscribers = session.get_subscribers(topic)
    for sub in subscribers:
        sub.send_frame(
            {
                "header": {
                    "id": hub.id_gen.message_id(),
                    "resource": "topic",
                    "method": "message",
                    "kind": "event",
                    "session": session_name,
                    "topic": topic,
                    "from": client.id,
                    **({"execAt": header["execAt"]} if "execAt" in header else {}),
                },
                "payload": frame.get("payload"),
            }
        )


def _send_topic_peers(hub: StarfishServer, session: object, topic: str) -> None:
    from .session import Session

    assert isinstance(session, Session)

    subscriber_ids = session.get_topic_subscriber_ids(topic)

    frame: StarfishFrame = {
        "header": {
            "id": hub.id_gen.message_id(),
            "resource": "topic",
            "method": "peers",
            "kind": "event",
            "topic": topic,
        },
        "payload": {"subscribers": subscriber_ids},
    }

    # Deliver to the topic's recipients: subscribers ∪ registered publishers
    # (§17.2). The payload lists subscribers only; publishers receive it so they
    # know who to send to.
    for recipient in session.get_topic_recipients(topic):
        recipient.send_frame(frame)
