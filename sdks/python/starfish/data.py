from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any, Literal

from .connection import Connection
from .emitter import EventStream
from .id import next_id
from .limits import MAX_DATA_VALUE_SIZE, validate_payload_size
from .session import Session
from .types import StarfishFrame, StarfishHeader

DataOp = Literal[
    "replace",
    "merge",
    "set.add",
    "set.remove",
    "list.add",
    "list.remove",
    "counter.add",
    "delete",
]


@dataclass
class SaveOptions:
    key: str
    scope: Literal["self", "session"]
    op: DataOp
    data: Any = None
    expected_version: int | None = None


@dataclass
class DataSubscribeOptions:
    """Selects the keys and/or prefixes for a per-key data subscription (§12.4).

    At least one key or prefix is required when passed to ``subscribe``. Passing
    an empty value to ``unsubscribe`` clears all subscriptions.
    """

    keys: list[str] = field(default_factory=list)
    prefixes: list[str] = field(default_factory=list)


@dataclass
class DataResult:
    key: str
    scope: str
    data: Any
    version: int
    # The operation that produced this change. Only set on data-change events.
    op: DataOp | None = None
    # The client that applied this change. Only set on data-change events.
    updated_by: str | None = None


class ConflictError(Exception):
    def __init__(self, message: str, current_version: int, current_data: Any = None) -> None:
        super().__init__(message)
        # The server's authoritative version. Retry save() with this as expected_version.
        self.current_version = current_version
        # The server's current value, so a retry can be built without an extra get.
        self.current_data = current_data


class Data:
    def __init__(self, connection: Connection, session: Session) -> None:
        self._connection = connection
        self._session = session
        self._key_streams: dict[str, EventStream[DataResult]] = {}

        # Per-connection subscription set (§12.4). Empty means "firehose": every
        # session-scoped change is delivered. Once non-empty, only matching keys
        # are delivered.
        self._subscribed_keys: set[str] = set()
        self._subscribed_prefixes: set[str] = set()

        self.changed: EventStream[DataResult] = EventStream()

        # Data subscriptions are per-connection and dropped even across a resume
        # (§12.4); replay them when the welcome reports a successful resume.
        self._connection.welcome.subscribe(self._on_welcome)

    def handle_frame(self, frame: StarfishFrame) -> None:
        if frame.header.resource == "data" and frame.header.method == "changed" and frame.payload:
            key = frame.payload["key"]
            scope = frame.payload["scope"]

            # Apply the per-key subscription filter (§12.4) before fanning out.
            if not self._delivers(key, scope):
                return

            result = DataResult(
                key=key,
                scope=scope,
                data=frame.payload.get("data"),
                version=frame.payload["version"],
                op=frame.payload.get("op"),
                updated_by=frame.payload.get("updatedBy"),
            )
            self.changed.emit(result)

            stream = self._key_streams.get(result.key)
            if stream:
                stream.emit(result)

    def key_stream(self, key: str) -> EventStream[DataResult]:
        stream = self._key_streams.get(key)
        if not stream:
            stream = EventStream()
            self._key_streams[key] = stream
        return stream

    async def save(self, options: SaveOptions) -> DataResult:
        session_name = self._require_session()

        if options.data is not None:
            validate_payload_size(json.dumps(options.data), MAX_DATA_VALUE_SIZE, "Data value")

        payload: dict[str, Any] = {
            "key": options.key,
            "scope": options.scope,
            "op": options.op,
        }
        if options.data is not None:
            payload["data"] = options.data
        if options.expected_version is not None:
            payload["expectedVersion"] = options.expected_version

        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("dsave"),
                resource="data",
                method="save",
                kind="request",
                session=session_name,
            ),
            payload=payload,
        )

        response = await self._connection.send_and_wait(frame)
        resp_payload = response.payload or {}

        if resp_payload.get("status") == "error":
            err = resp_payload.get("error", {})
            if err.get("code") == "data.conflict":
                details = resp_payload.get("details") or {}
                raise ConflictError(
                    err.get("message", "Version conflict"),
                    details.get("actualVersion", 0),
                    details.get("currentData"),
                )
            raise RuntimeError(f"Data save error: {err.get('message', 'Unknown error')}")

        return DataResult(
            key=resp_payload["key"],
            scope=resp_payload["scope"],
            data=resp_payload.get("data"),
            version=resp_payload["version"],
        )

    async def get(self, key: str, scope: Literal["self", "session"] = "session") -> DataResult:
        session_name = self._require_session()

        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("dget"),
                resource="data",
                method="get",
                kind="request",
                session=session_name,
            ),
            payload={"key": key, "scope": scope},
        )

        response = await self._connection.send_and_wait(frame)
        resp_payload = response.payload or {}

        if resp_payload.get("status") == "error":
            err = resp_payload.get("error", {})
            raise RuntimeError(f"Data get error: {err.get('message', 'Unknown error')}")

        return DataResult(
            key=resp_payload["key"],
            scope=resp_payload["scope"],
            data=resp_payload.get("data"),
            version=resp_payload["version"],
        )

    async def subscribe(self, options: DataSubscribeOptions) -> None:
        """Register a per-key/prefix subscription for ``session``-scoped data
        (§12.4).

        At least one key or prefix is required. Repeated calls are additive: the
        connection's subscription set becomes the union of everything registered.
        Once any subscription is active, ``changed`` (and ``key_stream``) fire
        only for keys that match a subscribed key exactly or start with a
        subscribed prefix.
        """
        if not options.keys and not options.prefixes:
            raise ValueError("data.subscribe requires at least one key or prefix")

        session_name = self._require_session()
        frame = self._subscription_frame("subscribe", session_name, options.keys, options.prefixes)
        await self._connection.send_and_wait(frame)

        self._subscribed_keys.update(options.keys)
        self._subscribed_prefixes.update(options.prefixes)

    async def unsubscribe(self, options: DataSubscribeOptions | None = None) -> None:
        """Remove specific keys and/or prefixes from the subscription set.

        Omitting both (or passing ``None``) clears **all** data subscriptions for
        the connection, restoring the firehose. Idempotent (§12.4): removing
        something never subscribed is a no-op. Delivery is fire-and-forget
        (mirroring topic unsubscribe); the local set is updated regardless.
        """
        keys = options.keys if options else []
        prefixes = options.prefixes if options else []

        session_name = self._require_session()
        frame = self._subscription_frame("unsubscribe", session_name, keys, prefixes)
        await self._connection.send(frame)

        if not keys and not prefixes:
            self._subscribed_keys.clear()
            self._subscribed_prefixes.clear()
        else:
            self._subscribed_keys.difference_update(keys)
            self._subscribed_prefixes.difference_update(prefixes)

    async def _on_welcome(self, frame: StarfishFrame) -> None:
        if (frame.payload or {}).get("resumed") is True:
            await self._resubscribe()

    async def _resubscribe(self) -> None:
        """Re-establish the current subscription set on a new connection.

        Subscriptions are per-connection (§12.4), so this runs after a successful
        resume. It sends a single additive ``data/subscribe`` carrying the full
        set and is best-effort: a failure does not abort recovery, and an empty
        set is a no-op.
        """
        if not self._subscribed_keys and not self._subscribed_prefixes:
            return

        session_name = self._session.current
        if not session_name:
            return

        frame = self._subscription_frame(
            "subscribe",
            session_name,
            list(self._subscribed_keys),
            list(self._subscribed_prefixes),
        )
        try:
            await self._connection.send_and_wait(frame)
        except Exception:
            pass  # best-effort; the caller can re-subscribe explicitly

    def _delivers(self, key: str, scope: str) -> bool:
        """Whether a ``data/changed`` event should reach handlers given the
        current subscription set (§12.4): ``self``-scoped changes are always
        delivered; with no subscription every change is delivered (the firehose);
        otherwise the key must match a subscribed key exactly or start with a
        subscribed prefix."""
        if scope == "self":
            return True
        if not self._subscribed_keys and not self._subscribed_prefixes:
            return True
        if key in self._subscribed_keys:
            return True
        return any(key.startswith(prefix) for prefix in self._subscribed_prefixes)

    def _subscription_frame(
        self, method: str, session_name: str, keys: list[str], prefixes: list[str]
    ) -> StarfishFrame:
        """Build a ``data/subscribe`` or ``data/unsubscribe`` request. Keys and
        prefixes are included only when non-empty; scope is always ``session``
        (§12.4)."""
        payload: dict[str, Any] = {"scope": "session"}
        if keys:
            payload["keys"] = keys
        if prefixes:
            payload["prefixes"] = prefixes

        return StarfishFrame(
            header=StarfishHeader(
                id=next_id("dsub"),
                resource="data",
                method=method,
                kind="request",
                session=session_name,
            ),
            payload=payload,
        )

    def _require_session(self) -> str:
        session = self._session.current
        if not session:
            raise RuntimeError("Not in a session. Call join() first.")
        return session
