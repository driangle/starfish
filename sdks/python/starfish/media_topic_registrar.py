"""Publisher-interest registration for media topics (spec §17.2).

Mirrors ``sdks/typescript/src/media-topic-registrar.ts``. Registers sender intent
on the first publication for a topic and withdraws it when the last one stops, so
the server delivers the ``topic/peers`` subscriber map to a publisher without it
subscribing to — and thereby receiving — its own topic.
"""

from __future__ import annotations

from .connection import Connection
from .id import next_id
from .session import Session
from .types import StarfishFrame, StarfishHeader


class TopicRegistrar:
    def __init__(self, connection: Connection, session: Session) -> None:
        self._connection = connection
        self._session = session
        # Active publications per topic; a topic is registered while this is > 0.
        self._counts: dict[str, int] = {}

    def add(self, topic: str) -> None:
        """Note a new publication on ``topic``, registering interest on the first."""
        count = self._counts.get(topic, 0)
        self._counts[topic] = count + 1
        if count == 0:
            self._send("register", topic)

    def remove(self, topic: str) -> bool:
        """Note a publication on ``topic`` stopping.

        Returns ``True`` when the last one is gone (interest withdrawn), so the
        caller can drop any cached state.
        """
        count = self._counts.get(topic, 0)
        if count > 1:
            self._counts[topic] = count - 1
            return False
        self._counts.pop(topic, None)
        if count == 1:
            self._send("unregister", topic)
            return True
        return False

    def _send(self, method: str, topic: str) -> None:
        session_name = self._session.current
        if not session_name:
            return
        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("reg"),
                resource="topic",
                method=method,
                kind="request",
                session=session_name,
                topic=topic,
            ),
        )
        # Fire-and-forget: registration is best-effort control-plane signaling.
        import asyncio

        asyncio.ensure_future(self._connection.send(frame))
