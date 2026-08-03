from __future__ import annotations

from typing import TYPE_CHECKING, Any, Callable

from .connection import Connection
from .emitter import EventStream
from .id import next_id
from .limits import validate_topic_name
from .session import Session
from .transport import make_rtc_state, rtc_channel_for_delivery, select_transport
from .types import PublishOptions, StarfishFrame, StarfishHeader

if TYPE_CHECKING:
    from .rtc import RTC


class Topics:
    def __init__(self, connection: Connection, session: Session, rtc: RTC | None = None) -> None:
        self._connection = connection
        self._session = session
        self._rtc = rtc
        self._topic_streams: dict[str, EventStream[StarfishFrame]] = {}
        self._subscriptions: set[str] = set()
        self._topic_peers: dict[str, set[str]] = {}

    async def subscribe(
        self, topic: str, callback: Callable[[StarfishFrame], None] | None = None
    ) -> StarfishFrame:
        validate_topic_name(topic)

        session_name = self._require_session()
        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("sub"),
                resource="topic",
                method="subscribe",
                kind="request",
                session=session_name,
                topic=topic,
            ),
        )

        response = await self._connection.send_and_wait(frame)
        self._subscriptions.add(topic)

        if callback:
            self.topic_stream(topic).subscribe(callback)

        return response

    async def unsubscribe(self, topic: str) -> None:
        session_name = self._require_session()
        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("unsub"),
                resource="topic",
                method="unsubscribe",
                kind="request",
                session=session_name,
                topic=topic,
            ),
        )

        await self._connection.send(frame)
        self._subscriptions.discard(topic)
        self._topic_peers.pop(topic, None)

    async def publish(
        self, topic: str, payload: Any, options: PublishOptions | None = None
    ) -> None:
        validate_topic_name(topic)

        session_name = self._require_session()
        header = StarfishHeader(
            id=next_id("pub"),
            resource="topic",
            method="publish",
            kind="request",
            session=session_name,
            topic=topic,
        )
        retain = bool(getattr(options, "retain", False))
        if options:
            header.delivery = options.delivery
            header.priority = options.priority
            header.ttl = options.ttl
            header.exec_at = options.exec_at
            header.meta = options.meta
        if retain:
            header.retain = True

        frame = StarfishFrame(header=header, payload=payload)

        delivery = options.delivery if options else None
        # A retained publish must reach the server so it can cache the value
        # (§8.4); it is always sent over WS regardless of prefer_transport.
        decision = (
            {"transport": "ws"} if retain else select_transport(frame, delivery, self._rtc_state())
        )
        if decision["transport"] == "rtc":
            channel = rtc_channel_for_delivery(delivery)
            for peer_id in decision.get("peers", []):
                self._rtc.send_to_peer(peer_id, channel, frame)  # type: ignore[union-attr]
        else:
            await self._connection.send(frame)

    def get_topic_peers(self, topic: str) -> list[str]:
        return list(self._topic_peers.get(topic, set()))

    def _rtc_state(self):
        return make_rtc_state(self._rtc, self.get_topic_peers)

    def topic_stream(self, topic: str) -> EventStream[StarfishFrame]:
        stream = self._topic_streams.get(topic)
        if not stream:
            stream = EventStream()
            self._topic_streams[topic] = stream
        return stream

    def handle_frame(self, frame: StarfishFrame) -> None:
        if frame.header.resource != "topic":
            return

        topic = frame.header.topic

        # Subscription map push (§17.1): record the subscriber set for this topic.
        if frame.header.method == "peers" and topic:
            subscribers = (frame.payload or {}).get("subscribers", [])
            self._topic_peers[topic] = set(subscribers)
            return

        if frame.header.method == "message" and topic:
            # Receiver-side validation (§17): drop RTC topic messages for topics
            # we are not subscribed to.
            if frame.header.transport == "rtc" and topic not in self._subscriptions:
                return

            stream = self._topic_streams.get(topic)
            if stream:
                stream.emit(frame)

    def _require_session(self) -> str:
        session = self._session.current
        if not session:
            raise RuntimeError("Not in a session. Call join() first.")
        return session
