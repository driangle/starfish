"""Integration tests: shared state operations."""

from __future__ import annotations

import asyncio

import pytest

from starfish import (
    ConflictError,
    JoinOptions,
    SetOptions,
    StarfishClient,
    StateResult,
    StateSubscribeOptions,
)
from starfish.pending import StarfishRequestError

from .conftest import create_client, unique_session


@pytest.mark.asyncio
class TestState:
    async def test_set_and_get_roundtrip(self, clients: list[StarfishClient]):
        session = unique_session()
        client = create_client("state-test")
        clients.append(client)
        await client.connect()
        await client.join(session, JoinOptions(create=True))

        saved = await client.state.set(
            SetOptions(key="score", scope="session", op="replace", value=42)
        )

        assert saved.key == "score"
        assert saved.value == 42
        assert saved.version >= 1

        fetched = await client.state.get("score", "session")
        assert fetched.value == 42
        assert fetched.version == saved.version

    async def test_set_merge(self, clients: list[StarfishClient]):
        session = unique_session()
        client = create_client("merge-test")
        clients.append(client)
        await client.connect()
        await client.join(session, JoinOptions(create=True))

        await client.state.set(
            SetOptions(key="config", scope="session", op="replace", value={"a": 1, "b": 2})
        )
        await client.state.set(
            SetOptions(key="config", scope="session", op="merge", value={"b": 99, "c": 3})
        )

        result = await client.state.get("config", "session")
        assert result.value == {"a": 1, "b": 99, "c": 3}

    async def test_counter_add(self, clients: list[StarfishClient]):
        session = unique_session()
        client = create_client("counter-test")
        clients.append(client)
        await client.connect()
        await client.join(session, JoinOptions(create=True))

        await client.state.set(SetOptions(key="counter", scope="session", op="replace", value=10))
        result = await client.state.set(
            SetOptions(key="counter", scope="session", op="counter.add", value=5)
        )

        assert result.value == 15

    async def test_expected_version_succeeds(self, clients: list[StarfishClient]):
        session = unique_session()
        client = create_client("occ-test")
        clients.append(client)
        await client.connect()
        await client.join(session, JoinOptions(create=True))

        v1 = await client.state.set(
            SetOptions(
                key="versioned", scope="session", op="replace", value="v1", expected_version=0
            )
        )
        assert v1.version == 1

        v2 = await client.state.set(
            SetOptions(
                key="versioned", scope="session", op="replace", value="v2", expected_version=1
            )
        )
        assert v2.version == 2
        assert v2.value == "v2"

    async def test_expected_version_rejects_mismatch(self, clients: list[StarfishClient]):
        session = unique_session()
        client = create_client("conflict-test")
        clients.append(client)
        await client.connect()
        await client.join(session, JoinOptions(create=True))

        await client.state.set(
            SetOptions(key="conflict", scope="session", op="replace", value="original")
        )

        with pytest.raises((ConflictError, RuntimeError, StarfishRequestError)):
            await client.state.set(
                SetOptions(
                    key="conflict",
                    scope="session",
                    op="replace",
                    value="bad",
                    expected_version=999,
                )
            )

    async def test_state_changed_events(self, clients: list[StarfishClient]):
        session = unique_session()

        writer = create_client("writer")
        clients.append(writer)
        await writer.connect()
        await writer.join(session, JoinOptions(create=True))

        observer = create_client("observer")
        clients.append(observer)
        await observer.connect()
        await observer.join(session, JoinOptions(create=True))

        changed: asyncio.Future[StateResult] = asyncio.get_event_loop().create_future()
        observer.state.changed.subscribe(
            lambda r: changed.set_result(r) if not changed.done() else None
        )

        await writer.state.set(SetOptions(key="color", scope="session", op="replace", value="blue"))

        result = await asyncio.wait_for(changed, timeout=5.0)
        assert result.key == "color"
        assert result.value == "blue"

    async def test_key_stream_filters(self, clients: list[StarfishClient]):
        session = unique_session()

        writer = create_client("writer")
        clients.append(writer)
        await writer.connect()
        await writer.join(session, JoinOptions(create=True))

        observer = create_client("observer")
        clients.append(observer)
        await observer.connect()
        await observer.join(session, JoinOptions(create=True))

        color_changes: list[StateResult] = []
        score_changes: list[StateResult] = []
        observer.state.key_stream("color").subscribe(lambda r: color_changes.append(r))
        observer.state.key_stream("score").subscribe(lambda r: score_changes.append(r))

        await writer.state.set(SetOptions(key="color", scope="session", op="replace", value="red"))
        await writer.state.set(SetOptions(key="score", scope="session", op="replace", value=100))

        await asyncio.sleep(0.5)

        assert len(color_changes) == 1
        assert color_changes[0].value == "red"
        assert len(score_changes) == 1
        assert score_changes[0].value == 100

    async def test_subscribe_filters_by_key_and_prefix(self, clients: list[StarfishClient]):
        session = unique_session()

        writer = create_client("writer")
        clients.append(writer)
        await writer.connect()
        await writer.join(session, JoinOptions(create=True))

        observer = create_client("observer")
        clients.append(observer)
        await observer.connect()
        await observer.join(session, JoinOptions(create=True))

        await observer.state.subscribe(StateSubscribeOptions(keys=["score"], prefixes=["sketch/"]))

        received: list[StateResult] = []
        observer.state.changed.subscribe(lambda r: received.append(r))

        await writer.state.set(SetOptions(key="score", scope="session", op="replace", value=1))
        await writer.state.set(SetOptions(key="sketch/a", scope="session", op="replace", value="x"))
        await writer.state.set(SetOptions(key="ignored", scope="session", op="replace", value="y"))

        await asyncio.sleep(0.5)

        assert sorted(r.key for r in received) == ["score", "sketch/a"]

    async def test_unsubscribe_restores_firehose(self, clients: list[StarfishClient]):
        session = unique_session()

        writer = create_client("writer")
        clients.append(writer)
        await writer.connect()
        await writer.join(session, JoinOptions(create=True))

        observer = create_client("observer")
        clients.append(observer)
        await observer.connect()
        await observer.join(session, JoinOptions(create=True))

        await observer.state.subscribe(StateSubscribeOptions(keys=["score"]))
        await observer.state.unsubscribe()

        received: list[StateResult] = []
        observer.state.changed.subscribe(lambda r: received.append(r))

        await writer.state.set(SetOptions(key="anything", scope="session", op="replace", value=1))

        await asyncio.sleep(0.5)

        assert [r.key for r in received] == ["anything"]

    async def test_set_add_and_remove(self, clients: list[StarfishClient]):
        session = unique_session()
        client = create_client("set-ops")
        clients.append(client)
        await client.connect()
        await client.join(session, JoinOptions(create=True))

        await client.state.set(SetOptions(key="tags", scope="session", op="set.add", value="red"))
        await client.state.set(SetOptions(key="tags", scope="session", op="set.add", value="blue"))

        after_add = await client.state.get("tags", "session")
        assert "red" in after_add.value
        assert "blue" in after_add.value

        await client.state.set(
            SetOptions(key="tags", scope="session", op="set.remove", value="red")
        )

        after_remove = await client.state.get("tags", "session")
        assert "blue" in after_remove.value
        assert "red" not in after_remove.value

    async def test_list_add_and_remove(self, clients: list[StarfishClient]):
        session = unique_session()
        client = create_client("list-ops")
        clients.append(client)
        await client.connect()
        await client.join(session, JoinOptions(create=True))

        await client.state.set(
            SetOptions(key="queue", scope="session", op="list.add", value="first")
        )
        await client.state.set(
            SetOptions(key="queue", scope="session", op="list.add", value="second")
        )

        after_add = await client.state.get("queue", "session")
        assert after_add.value == ["first", "second"]

        await client.state.set(
            SetOptions(key="queue", scope="session", op="list.remove", value="first")
        )

        after_remove = await client.state.get("queue", "session")
        assert after_remove.value == ["second"]

    async def test_delete_removes_key(self, clients: list[StarfishClient]):
        session = unique_session()
        client = create_client("delete-test")
        clients.append(client)
        await client.connect()
        await client.join(session, JoinOptions(create=True))

        await client.state.set(
            SetOptions(key="temp", scope="session", op="replace", value="exists")
        )
        await client.state.set(SetOptions(key="temp", scope="session", op="delete"))

        fetched = await client.state.get("temp", "session")
        assert fetched.value is None

    async def test_self_scoped_state_isolated_per_client(self, clients: list[StarfishClient]):
        session = unique_session()

        writer = create_client("writer")
        clients.append(writer)
        await writer.connect()
        await writer.join(session, JoinOptions(create=True))

        await writer.state.set(
            SetOptions(key="secret", scope="self", op="replace", value="private-data")
        )

        # The writer reads back its own self-scoped value.
        own = await writer.state.get("secret", "self")
        assert own.value == "private-data"

        # A second client's self store is its own; it never wrote "secret".
        reader = create_client("reader")
        clients.append(reader)
        await reader.connect()
        await reader.join(session, JoinOptions(create=True))

        other = await reader.state.get("secret", "self")
        assert other.value is None
