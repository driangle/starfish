from __future__ import annotations

import asyncio
from typing import Any, Callable

from .clock import Clock
from .connection import Connection
from .data import Data, DataResult, DataSubscribeOptions, SaveOptions
from .emitter import EventStream, Observable, Unsubscribe
from .events import Events
from .heartbeat import Heartbeat
from .join_project import join_project
from .media import Media
from .messaging import Messaging
from .pool import (
    Pool,
    PoolEnteredResult,
    PoolEnterOptions,
    PoolMatchResult,
    PoolMember,
    PoolPolicyEnterOptions,
)
from .presence import Presence
from .rtc import RTC
from .rtc_types import RTCPeerInfo
from .scheduled_delivery import ScheduledDelivery
from .session import ClientInfo, JoinOptions, Session
from .topics import Topics
from .types import (
    ConnectionState,
    EventFilter,
    HeaderOptions,
    PublishOptions,
    StarfishClientOptions,
    StarfishFrame,
)


class StarfishClient:
    def __init__(self, options: StarfishClientOptions) -> None:
        self._connection = Connection(options)
        self._heartbeat = Heartbeat(self._connection)
        self.clock = Clock(self._connection)
        self._events = Events()
        self._session = Session(self._connection)
        self._rtc = RTC(self._connection, self._session, options.rtc) if options.rtc else None
        self._topics = Topics(self._connection, self._session, self._rtc)
        self._media = (
            Media(self._rtc, self._session, self._connection, self._topics) if self._rtc else None
        )
        self._messaging = Messaging(self._connection, self._session, self._rtc)
        self._presence = Presence(self._connection, self._session)
        self._data = Data(self._connection, self._session)
        self._pool = Pool(self._connection)
        self._scheduled_delivery = ScheduledDelivery(self.clock, self._dispatch_frame)

        self._connection.frames.subscribe(self._handle_frame)
        self._connection.state.subscribe(self._on_state_change)

        if self._rtc:
            # Frames arriving over RTC data channels re-enter the normal dispatch path.
            self._rtc.frames.subscribe(self._scheduled_delivery.handle)

    def _on_state_change(self, state: ConnectionState) -> None:
        if state == ConnectionState.CONNECTED:
            self._heartbeat.start()
            self.clock.resume()
        else:
            self._heartbeat.stop()
            self.clock.pause()

    def _handle_frame(self, frame: StarfishFrame) -> None:
        if frame.header.resource == "rtc" and self._rtc:
            self._rtc.handle_frame(frame)
        else:
            self._scheduled_delivery.handle(frame)

    def _dispatch_frame(self, frame: StarfishFrame) -> None:
        self._session.handle_frame(frame)
        self._topics.handle_frame(frame)
        self._presence.handle_frame(frame)
        self._data.handle_frame(frame)
        if self._media:
            self._media.handle_frame(frame)
        self._pool.handle_frame(frame)
        self._events.dispatch(frame)

    @property
    def connection_state(self) -> Observable[ConnectionState]:
        return self._connection.state

    @property
    def client_id(self) -> str | None:
        return self._connection.client_id

    @property
    def project(self) -> str | None:
        """The effective Project assigned by the server (spec 3.5), or None before
        the handshake completes."""
        return self._connection.project

    @property
    def session(self) -> Session:
        return self._session

    @property
    def clients(self) -> Observable[list[ClientInfo]]:
        return self._session.clients

    @property
    def peers(self) -> Observable[list[ClientInfo]]:
        return self._session.peers

    async def connect(self, project: str | None = None) -> None:
        if project is not None:
            self._connection.set_project(project)  # declares project at handshake (spec 3.5.1)
        await self._connection.connect()

    async def join_project(
        self,
        project: str,
        *,
        policy: str | None = None,
        attributes: dict[str, Any] | None = None,
    ) -> StarfishFrame:
        """Connect (declaring ``project``), enter the named-or-default policy, and
        auto-join the matched session in one call (spec 7.12)."""
        return await join_project(self, project, policy=policy, attributes=attributes)

    async def disconnect(self) -> None:
        self._heartbeat.stop()
        self._scheduled_delivery.clear()
        self.clock.pause()
        if self._rtc:
            self._rtc.close_all()
        await self._connection.disconnect()

    # --- Session ---

    async def join(self, session: str, options: JoinOptions | None = None) -> StarfishFrame:
        response = await self._session.join(session, options)
        # Presence sync-on-join (§6.5): seed peer presence from the join response
        # so the presence observable reflects where everyone already is without
        # waiting for the next presence/updated event.
        self._presence.seed(self._session.clients.value)
        return response

    async def leave(self) -> None:
        if self._rtc:
            self._rtc.close_all()
        await self._session.leave()

    # --- RTC ---

    def _rtc_or_throw(self) -> RTC:
        if self._rtc is None:
            raise RuntimeError("RTC is not enabled. Provide rtc options in StarfishClientOptions.")
        return self._rtc

    @property
    def rtc_peers(self) -> Observable[list[RTCPeerInfo]] | None:
        return self._rtc.rtc_peers if self._rtc else None

    async def connect_rtc(self, peer_id: str, channels: list[str] | None = None) -> None:
        await self._rtc_or_throw().connect(peer_id, channels)

    async def disconnect_rtc(self, peer_id: str) -> None:
        await self._rtc_or_throw().disconnect(peer_id)

    def rtc_send(self, peer_id: str, channel: str, payload: Any) -> None:
        self._rtc_or_throw().send(peer_id, channel, payload)

    def get_peer_connection(self, peer_id: str) -> Any:
        """The live peer connection for a peer (``None`` if none). Escape hatch."""
        return self._rtc.get_peer_connection(peer_id) if self._rtc else None

    # --- Media (§18) ---

    @property
    def media(self) -> Media:
        """The realtime media plane (§18). Raises if RTC is not enabled."""
        self._rtc_or_throw()
        return self._media  # type: ignore[return-value]

    # --- Topics ---

    async def subscribe(
        self, topic: str, callback: Callable[[StarfishFrame], None] | None = None
    ) -> StarfishFrame:
        return await self._topics.subscribe(topic, callback)

    async def unsubscribe(self, topic: str) -> None:
        await self._topics.unsubscribe(topic)

    async def publish(
        self, topic: str, payload: Any, options: PublishOptions | None = None
    ) -> None:
        await self._topics.publish(topic, payload, options)

    def topic_stream(self, topic: str) -> EventStream[StarfishFrame]:
        return self._topics.topic_stream(topic)

    # --- Messaging ---

    async def send(
        self, to: str | list[str], payload: Any, options: HeaderOptions | None = None
    ) -> None:
        await self._messaging.send(to, payload, options)

    async def broadcast(
        self, payload: Any, *, include_self: bool = False, options: HeaderOptions | None = None
    ) -> None:
        await self._messaging.broadcast(payload, include_self=include_self, options=options)

    # --- Presence ---

    @property
    def presence(self) -> Observable[dict[Any, Any]]:
        return self._presence.presence

    def presence_set(self, payload: Any) -> None:
        self._presence.set(payload)

    async def presence_set_async(self, payload: Any) -> None:
        await self._presence.set_async(payload)

    # --- Data ---

    @property
    def data_changed(self) -> EventStream[DataResult]:
        return self._data.changed

    def data_key_stream(self, key: str) -> EventStream[DataResult]:
        return self._data.key_stream(key)

    async def save(self, options: SaveOptions) -> DataResult:
        return await self._data.save(options)

    async def get(self, key: str, scope: str = "session") -> DataResult:
        return await self._data.get(key, scope)  # type: ignore[arg-type]

    async def subscribe_data(self, options: DataSubscribeOptions) -> None:
        """Register a per-key/prefix subscription for session-scoped data (§12.4).

        At least one key or prefix is required; repeated calls are additive. Once
        any subscription is active, ``data_changed`` (and ``data_key_stream``)
        fire only for keys matching a subscribed key or prefix. Subscriptions are
        per-connection and are re-established automatically after a resume."""
        await self._data.subscribe(options)

    async def unsubscribe_data(self, options: DataSubscribeOptions | None = None) -> None:
        """Remove keys/prefixes from the data subscription set (§12.4). Passing
        ``None`` clears all data subscriptions, restoring the firehose."""
        await self._data.unsubscribe(options)

    # --- Pool ---

    async def pool_enter(
        self, options: PoolEnterOptions | PoolPolicyEnterOptions
    ) -> PoolEnteredResult:
        return await self._pool.enter(options)

    async def pool_leave(self, pool: str) -> None:
        await self._pool.leave(pool)

    async def pool_claim(self, pool: str, target: str) -> None:
        await self._pool.claim(pool, target)

    async def pool_accept(self, pool: str, from_: str) -> None:
        await self._pool.accept(pool, from_)

    async def pool_reject(self, pool: str, from_: str) -> None:
        await self._pool.reject(pool, from_)

    async def pool_assign(self, pool: str, groups: list[list[str]]) -> StarfishFrame:
        return await self._pool.assign(pool, groups)

    def pool_members(self, pool: str) -> Observable[list[PoolMember]]:
        return self._pool.members(pool)

    @property
    def pool_matched(self) -> EventStream[PoolMatchResult]:
        return self._pool.matched

    # --- Events ---

    def events(self, filter: EventFilter | None = None) -> EventStream[StarfishFrame]:
        return self._events.events(filter)

    def on(self, callback: Callable[[StarfishFrame], None]) -> Unsubscribe:
        return self._events.subscribe(callback)

    def at(self, server_time: float, callback: Callable[[], None]) -> asyncio.TimerHandle:
        return self.clock.at(server_time, callback)
