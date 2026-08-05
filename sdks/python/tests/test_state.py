from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock

import pytest

from starfish.connection import Connection
from starfish.session import Session
from starfish.state import (
    ConflictError,
    SetOptions,
    State,
    StateResult,
    StateSubscribeOptions,
)
from starfish.types import StarfishClientOptions, StarfishFrame, StarfishHeader


def ok_response(method: str) -> StarfishFrame:
    return StarfishFrame(
        header=StarfishHeader(id="resp", resource="state", method=method, kind="response"),
        payload={"status": "ok"},
    )


def changed_frame(key: str, scope: str = "session", version: int = 1) -> StarfishFrame:
    return StarfishFrame(
        header=StarfishHeader(id="evt", resource="state", method="changed", kind="event"),
        payload={"key": key, "scope": scope, "value": {}, "version": version},
    )


def make_connection() -> Connection:
    opts = StarfishClientOptions(server="ws://localhost:8080")
    conn = Connection(opts)
    conn.client_id = "me-123"
    conn.send = AsyncMock()
    conn.send_and_wait = AsyncMock()
    return conn


def make_session(conn: Connection, session_name: str = "room-1") -> Session:
    session = Session(conn)
    session._session = session_name
    return session


class TestStateSet:
    @pytest.mark.asyncio
    async def test_set_replace(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="state",
                method="set",
                kind="response",
            ),
            payload={
                "status": "ok",
                "key": "score",
                "scope": "session",
                "value": {"points": 42},
                "version": 1,
            },
        )

        session = make_session(conn)
        state = State(conn, session)

        result = await state.set(
            SetOptions(key="score", scope="session", op="replace", value={"points": 42})
        )

        assert result.key == "score"
        assert result.scope == "session"
        assert result.value == {"points": 42}
        assert result.version == 1

        frame = conn.send_and_wait.call_args[0][0]
        assert frame.header.resource == "state"
        assert frame.header.method == "set"
        assert frame.payload["key"] == "score"
        assert frame.payload["op"] == "replace"

    @pytest.mark.asyncio
    async def test_set_with_expected_version(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="state",
                method="set",
                kind="response",
            ),
            payload={"status": "ok", "key": "k", "scope": "session", "value": {}, "version": 2},
        )

        session = make_session(conn)
        state = State(conn, session)

        await state.set(
            SetOptions(key="k", scope="session", op="merge", value={}, expected_version=1)
        )

        frame = conn.send_and_wait.call_args[0][0]
        assert frame.payload["expectedVersion"] == 1

    @pytest.mark.asyncio
    async def test_set_conflict_raises(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="state",
                method="set",
                kind="response",
            ),
            payload={
                "status": "error",
                "error": {
                    "code": "state.conflict",
                    "resource": "state",
                    "message": "Version mismatch.",
                    "retry": True,
                },
                "details": {
                    "key": "k",
                    "expectedVersion": 1,
                    "actualVersion": 5,
                    "currentValue": 47,
                },
            },
        )

        session = make_session(conn)
        state = State(conn, session)

        with pytest.raises(ConflictError) as exc_info:
            await state.set(
                SetOptions(key="k", scope="session", op="replace", value="x", expected_version=1)
            )

        assert exc_info.value.current_version == 5
        assert exc_info.value.current_value == 47

    @pytest.mark.asyncio
    async def test_set_non_conflict_error_raises_runtime_error(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="state",
                method="set",
                kind="response",
            ),
            payload={
                "status": "error",
                "error": {
                    "code": "state.forbidden",
                    "resource": "state",
                    "message": "Not allowed.",
                },
            },
        )

        session = make_session(conn)
        state = State(conn, session)

        with pytest.raises(RuntimeError, match="Not allowed."):
            await state.set(
                SetOptions(key="k", scope="session", op="replace", value="x", expected_version=1)
            )

    @pytest.mark.asyncio
    async def test_set_raises_when_not_in_session(self):
        conn = make_connection()
        session = Session(conn)
        state = State(conn, session)

        with pytest.raises(RuntimeError, match="Not in a session"):
            await state.set(SetOptions(key="k", scope="session", op="replace", value="x"))

    @pytest.mark.asyncio
    async def test_set_validates_value_size(self):
        conn = make_connection()
        session = make_session(conn)
        state = State(conn, session)

        large_value = "x" * 300_000
        with pytest.raises(ValueError, match="exceeds size limit"):
            await state.set(SetOptions(key="k", scope="session", op="replace", value=large_value))

    @pytest.mark.asyncio
    async def test_set_without_value(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="state",
                method="set",
                kind="response",
            ),
            payload={
                "status": "ok",
                "key": "k",
                "scope": "session",
                "value": None,
                "version": 0,
            },
        )

        session = make_session(conn)
        state = State(conn, session)

        await state.set(SetOptions(key="k", scope="session", op="delete"))

        frame = conn.send_and_wait.call_args[0][0]
        assert "value" not in frame.payload


class TestStateGet:
    @pytest.mark.asyncio
    async def test_get_returns_result(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="state",
                method="get",
                kind="response",
            ),
            payload={
                "status": "ok",
                "key": "config",
                "scope": "session",
                "value": {"theme": "dark"},
                "version": 5,
            },
        )

        session = make_session(conn)
        state = State(conn, session)

        result = await state.get("config", "session")

        assert result.key == "config"
        assert result.value == {"theme": "dark"}
        assert result.version == 5

        frame = conn.send_and_wait.call_args[0][0]
        assert frame.header.resource == "state"
        assert frame.header.method == "get"
        assert frame.payload == {"key": "config", "scope": "session"}

    @pytest.mark.asyncio
    async def test_get_raises_when_not_in_session(self):
        conn = make_connection()
        session = Session(conn)
        state = State(conn, session)

        with pytest.raises(RuntimeError, match="Not in a session"):
            await state.get("key")


class TestStateChanged:
    def test_handle_frame_emits_changed_event(self):
        conn = make_connection()
        session = make_session(conn)
        state = State(conn, session)

        received: list[StateResult] = []
        state.changed.subscribe(lambda r: received.append(r))

        state.handle_frame(
            StarfishFrame(
                header=StarfishHeader(
                    id="evt_1",
                    resource="state",
                    method="changed",
                    kind="event",
                ),
                payload={"key": "score", "scope": "session", "value": {"points": 10}, "version": 2},
            )
        )

        assert len(received) == 1
        assert received[0].key == "score"
        assert received[0].value == {"points": 10}
        assert received[0].version == 2

    def test_handle_frame_surfaces_op_and_updated_by(self):
        conn = make_connection()
        session = make_session(conn)
        state = State(conn, session)

        received: list[StateResult] = []
        state.changed.subscribe(lambda r: received.append(r))

        state.handle_frame(
            StarfishFrame(
                header=StarfishHeader(
                    id="evt_1",
                    resource="state",
                    method="changed",
                    kind="event",
                ),
                payload={
                    "key": "score",
                    "scope": "session",
                    "op": "counter.add",
                    "value": 12,
                    "version": 3,
                    "updatedBy": "client_a7f3",
                },
            )
        )

        assert len(received) == 1
        assert received[0].op == "counter.add"
        assert received[0].updated_by == "client_a7f3"

    def test_handle_frame_emits_to_key_stream(self):
        conn = make_connection()
        session = make_session(conn)
        state = State(conn, session)

        received: list[StateResult] = []
        state.key_stream("score").subscribe(lambda r: received.append(r))

        state.handle_frame(
            StarfishFrame(
                header=StarfishHeader(
                    id="evt_1",
                    resource="state",
                    method="changed",
                    kind="event",
                ),
                payload={"key": "score", "scope": "session", "value": 100, "version": 1},
            )
        )
        state.handle_frame(
            StarfishFrame(
                header=StarfishHeader(
                    id="evt_2",
                    resource="state",
                    method="changed",
                    kind="event",
                ),
                payload={"key": "other", "scope": "session", "value": "x", "version": 1},
            )
        )

        assert len(received) == 1
        assert received[0].key == "score"

    def test_handle_frame_ignores_non_state_frames(self):
        conn = make_connection()
        session = make_session(conn)
        state = State(conn, session)

        received: list[StateResult] = []
        state.changed.subscribe(lambda r: received.append(r))

        state.handle_frame(
            StarfishFrame(
                header=StarfishHeader(
                    id="evt_1",
                    resource="presence",
                    method="updated",
                    kind="event",
                ),
                payload={"x": 1},
            )
        )

        assert len(received) == 0

    def test_handle_frame_ignores_frames_without_payload(self):
        conn = make_connection()
        session = make_session(conn)
        state = State(conn, session)

        received: list[StateResult] = []
        state.changed.subscribe(lambda r: received.append(r))

        state.handle_frame(
            StarfishFrame(
                header=StarfishHeader(
                    id="evt_1",
                    resource="state",
                    method="changed",
                    kind="event",
                ),
            )
        )

        assert len(received) == 0


class TestStateSubscribe:
    @pytest.mark.asyncio
    async def test_subscribe_sends_keys_and_prefixes(self):
        conn = make_connection()
        conn.send_and_wait.return_value = ok_response("subscribe")
        state = State(conn, make_session(conn))

        await state.subscribe(StateSubscribeOptions(keys=["score"], prefixes=["sketch/"]))

        frame = conn.send_and_wait.call_args[0][0]
        assert frame.header.resource == "state"
        assert frame.header.method == "subscribe"
        assert frame.header.session == "room-1"
        assert frame.payload == {"scope": "session", "keys": ["score"], "prefixes": ["sketch/"]}

    @pytest.mark.asyncio
    async def test_subscribe_requires_key_or_prefix(self):
        conn = make_connection()
        state = State(conn, make_session(conn))

        with pytest.raises(ValueError, match="at least one key or prefix"):
            await state.subscribe(StateSubscribeOptions())

        conn.send_and_wait.assert_not_called()

    @pytest.mark.asyncio
    async def test_subscribe_requires_session(self):
        conn = make_connection()
        state = State(conn, Session(conn))

        with pytest.raises(RuntimeError, match="Not in a session"):
            await state.subscribe(StateSubscribeOptions(keys=["score"]))

    @pytest.mark.asyncio
    async def test_subscribe_is_additive(self):
        conn = make_connection()
        conn.send_and_wait.return_value = ok_response("subscribe")
        state = State(conn, make_session(conn))

        await state.subscribe(StateSubscribeOptions(keys=["a"]))
        await state.subscribe(StateSubscribeOptions(keys=["b"], prefixes=["p/"]))

        assert state._subscribed_keys == {"a", "b"}
        assert state._subscribed_prefixes == {"p/"}


class TestSubscriptionFilter:
    @pytest.mark.asyncio
    async def test_firehose_when_no_subscription(self):
        conn = make_connection()
        state = State(conn, make_session(conn))

        received: list[StateResult] = []
        state.changed.subscribe(lambda r: received.append(r))

        state.handle_frame(changed_frame("anything"))

        assert [r.key for r in received] == ["anything"]

    @pytest.mark.asyncio
    async def test_exact_key_match_delivers_only_subscribed(self):
        conn = make_connection()
        conn.send_and_wait.return_value = ok_response("subscribe")
        state = State(conn, make_session(conn))
        await state.subscribe(StateSubscribeOptions(keys=["score"]))

        received: list[StateResult] = []
        state.changed.subscribe(lambda r: received.append(r))

        state.handle_frame(changed_frame("score"))
        state.handle_frame(changed_frame("other"))

        assert [r.key for r in received] == ["score"]

    @pytest.mark.asyncio
    async def test_prefix_match(self):
        conn = make_connection()
        conn.send_and_wait.return_value = ok_response("subscribe")
        state = State(conn, make_session(conn))
        await state.subscribe(StateSubscribeOptions(prefixes=["sketch/"]))

        received: list[StateResult] = []
        state.changed.subscribe(lambda r: received.append(r))

        state.handle_frame(changed_frame("sketch/1"))
        state.handle_frame(changed_frame("sketch/2/layer"))
        state.handle_frame(changed_frame("score"))

        assert [r.key for r in received] == ["sketch/1", "sketch/2/layer"]

    @pytest.mark.asyncio
    async def test_self_scope_always_delivered(self):
        conn = make_connection()
        conn.send_and_wait.return_value = ok_response("subscribe")
        state = State(conn, make_session(conn))
        await state.subscribe(StateSubscribeOptions(keys=["score"]))

        received: list[StateResult] = []
        state.changed.subscribe(lambda r: received.append(r))

        state.handle_frame(changed_frame("cursor", scope="self"))

        assert [r.key for r in received] == ["cursor"]


class TestStateUnsubscribe:
    @pytest.mark.asyncio
    async def test_unsubscribe_removes_specific_keys(self):
        conn = make_connection()
        conn.send_and_wait.return_value = ok_response("subscribe")
        state = State(conn, make_session(conn))
        await state.subscribe(StateSubscribeOptions(keys=["a", "b"], prefixes=["p/"]))

        await state.unsubscribe(StateSubscribeOptions(keys=["a"]))

        assert state._subscribed_keys == {"b"}
        assert state._subscribed_prefixes == {"p/"}

        frame = conn.send.call_args[0][0]
        assert frame.header.method == "unsubscribe"
        assert frame.payload == {"scope": "session", "keys": ["a"]}

    @pytest.mark.asyncio
    async def test_unsubscribe_all_clears_set(self):
        conn = make_connection()
        conn.send_and_wait.return_value = ok_response("subscribe")
        state = State(conn, make_session(conn))
        await state.subscribe(StateSubscribeOptions(keys=["a"], prefixes=["p/"]))

        await state.unsubscribe()

        assert state._subscribed_keys == set()
        assert state._subscribed_prefixes == set()

        frame = conn.send.call_args[0][0]
        assert frame.payload == {"scope": "session"}

    @pytest.mark.asyncio
    async def test_unsubscribe_all_restores_firehose(self):
        conn = make_connection()
        conn.send_and_wait.return_value = ok_response("subscribe")
        state = State(conn, make_session(conn))
        await state.subscribe(StateSubscribeOptions(keys=["score"]))
        await state.unsubscribe()

        received: list[StateResult] = []
        state.changed.subscribe(lambda r: received.append(r))

        state.handle_frame(changed_frame("other"))

        assert [r.key for r in received] == ["other"]

    @pytest.mark.asyncio
    async def test_unsubscribe_unknown_key_is_noop(self):
        conn = make_connection()
        conn.send_and_wait.return_value = ok_response("subscribe")
        state = State(conn, make_session(conn))
        await state.subscribe(StateSubscribeOptions(keys=["a"]))

        await state.unsubscribe(StateSubscribeOptions(keys=["never"]))

        assert state._subscribed_keys == {"a"}


class TestResubscribeOnResume:
    @pytest.mark.asyncio
    async def test_resubscribe_replays_set_on_resumed_welcome(self):
        conn = make_connection()
        conn.send_and_wait.return_value = ok_response("subscribe")
        state = State(conn, make_session(conn))
        await state.subscribe(StateSubscribeOptions(keys=["score"], prefixes=["sketch/"]))
        conn.send_and_wait.reset_mock()

        conn.welcome.emit(
            StarfishFrame(
                header=StarfishHeader(id="w", resource="client", method="welcome", kind="response"),
                payload={"resumed": True},
            )
        )
        await asyncio.sleep(0)

        frame = conn.send_and_wait.call_args[0][0]
        assert frame.header.method == "subscribe"
        assert set(frame.payload["keys"]) == {"score"}
        assert set(frame.payload["prefixes"]) == {"sketch/"}

    @pytest.mark.asyncio
    async def test_no_resubscribe_on_fresh_welcome(self):
        conn = make_connection()
        conn.send_and_wait.return_value = ok_response("subscribe")
        state = State(conn, make_session(conn))
        await state.subscribe(StateSubscribeOptions(keys=["score"]))
        conn.send_and_wait.reset_mock()

        conn.welcome.emit(
            StarfishFrame(
                header=StarfishHeader(id="w", resource="client", method="welcome", kind="response"),
                payload={"resumed": False},
            )
        )
        await asyncio.sleep(0)

        conn.send_and_wait.assert_not_called()

    @pytest.mark.asyncio
    async def test_resubscribe_noop_when_no_subscriptions(self):
        conn = make_connection()
        # The State instance registers the welcome listener via its constructor.
        State(conn, make_session(conn))

        conn.welcome.emit(
            StarfishFrame(
                header=StarfishHeader(id="w", resource="client", method="welcome", kind="response"),
                payload={"resumed": True},
            )
        )
        await asyncio.sleep(0)

        conn.send_and_wait.assert_not_called()
