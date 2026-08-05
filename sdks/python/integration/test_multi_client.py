"""Integration tests: multi-client Project isolation + session instances.

End-to-end conformance for the multi-client feature (protocol §3.5 Projects,
§6.1 session instances, §25 rule 10), exercised through the public Python SDK
against a running server. Isolation is asserted through client-observable state
(session membership, presence, state, pool matches) — the SDK runs over the wire
and cannot inspect server internals.

The authenticator scenario (Project override / ``project.forbidden``) needs a
server configured with a custom authenticator and is covered by the server unit
tests (servers/typescript/src/multi_client.test.ts,
servers/golang/starfish/multi_client_test.go).
"""

from __future__ import annotations

import asyncio

import pytest

from starfish import (
    JoinOptions,
    PoolEnterOptions,
    SetOptions,
    StarfishClient,
    StarfishRequestError,
)

from .conftest import create_client, unique_project, unique_session


async def _wait_for(predicate, timeout: float = 2.0) -> bool:
    """Poll until ``predicate()`` is truthy, or the timeout elapses."""
    deadline = asyncio.get_event_loop().time() + timeout
    while asyncio.get_event_loop().time() < deadline:
        if predicate():
            return True
        await asyncio.sleep(0.025)
    return bool(predicate())


@pytest.mark.asyncio
class TestProjectIsolation:
    async def test_same_name_different_projects_isolated(self, clients: list[StarfishClient]):
        session = unique_session()
        proj_a = unique_project()
        proj_b = unique_project()

        a = create_client("a", project=proj_a)
        clients.append(a)
        await a.connect()
        await a.join(session, JoinOptions(create=True))

        b = create_client("b", project=proj_b)
        clients.append(b)
        await b.connect()
        await b.join(session, JoinOptions(create=True))

        assert a.project == proj_a
        assert b.project == proj_b
        assert [c.id for c in a.clients.value] == [a.client_id]
        assert [c.id for c in b.clients.value] == [b.client_id]
        assert a.peers.value == []
        assert b.peers.value == []

    async def test_presence_does_not_leak(self, clients: list[StarfishClient]):
        session = unique_session()

        a = create_client("a", project=unique_project())
        clients.append(a)
        await a.connect()
        await a.join(session, JoinOptions(create=True))

        b = create_client("b", project=unique_project())
        clients.append(b)
        await b.connect()
        await b.join(session, JoinOptions(create=True))

        await a.presence_set_async({"status": "ready"})
        await asyncio.sleep(0.3)

        assert len(b.presence.value) == 0

    async def test_state_does_not_leak(self, clients: list[StarfishClient]):
        session = unique_session()

        a = create_client("a", project=unique_project())
        clients.append(a)
        await a.connect()
        await a.join(session, JoinOptions(create=True))

        b = create_client("b", project=unique_project())
        clients.append(b)
        await b.connect()
        await b.join(session, JoinOptions(create=True))

        await a.state.set(SetOptions(key="score", scope="session", op="replace", value=42))

        a_read = await a.state.get("score", "session")
        b_read = await b.state.get("score", "session")
        assert a_read.value == 42
        assert b_read.value is None
        assert b_read.version == 0


@pytest.mark.asyncio
class TestSessionInstances:
    async def test_different_instances_are_distinct(self, clients: list[StarfishClient]):
        session = unique_session()
        proj = unique_project()

        a = create_client("a", project=proj)
        clients.append(a)
        await a.connect()
        await a.join(session, JoinOptions(instance="monday", create=True))

        b = create_client("b", project=proj)
        clients.append(b)
        await b.connect()
        await b.join(session, JoinOptions(instance="tuesday", create=True))

        assert a.peers.value == []
        assert b.peers.value == []

    async def test_same_triple_merges(self, clients: list[StarfishClient]):
        session = unique_session()
        proj = unique_project()

        a = create_client("a", project=proj)
        clients.append(a)
        await a.connect()
        await a.join(session, JoinOptions(instance="monday", create=True))

        b = create_client("b", project=proj)
        clients.append(b)
        await b.connect()
        await b.join(session, JoinOptions(instance="monday", create=True))

        assert a.client_id in [c.id for c in b.peers.value]
        assert await _wait_for(lambda: b.client_id in [c.id for c in a.peers.value])


@pytest.mark.asyncio
class TestBackwardsCompatibility:
    async def test_default_project_and_instance_merge(self, clients: list[StarfishClient]):
        session = unique_session()

        a = create_client("a")
        clients.append(a)
        await a.connect()
        await a.join(session, JoinOptions(create=True))

        b = create_client("b")
        clients.append(b)
        await b.connect()
        await b.join(session, JoinOptions(create=True))

        assert a.project == "default"
        assert b.project == "default"
        assert a.client_id in [c.id for c in b.peers.value]
        assert await _wait_for(lambda: b.client_id in [c.id for c in a.peers.value])


@pytest.mark.asyncio
class TestAmbiguousInstance:
    async def test_second_instance_on_one_connection_rejected(self, clients: list[StarfishClient]):
        session = unique_session()
        a = create_client("a", project=unique_project())
        clients.append(a)
        await a.connect()
        await a.join(session, JoinOptions(instance="monday", create=True))

        with pytest.raises(StarfishRequestError) as exc_info:
            await a.join(session, JoinOptions(instance="tuesday", create=True))
        assert exc_info.value.code == "session.ambiguous_instance"

    async def test_rejoin_same_instance_succeeds(self, clients: list[StarfishClient]):
        session = unique_session()
        a = create_client("a", project=unique_project())
        clients.append(a)
        await a.connect()
        await a.join(session, JoinOptions(instance="monday", create=True))
        # Same (name, instance) again is not ambiguous.
        await a.join(session, JoinOptions(instance="monday", create=True))


@pytest.mark.asyncio
class TestPoolIsolation:
    async def test_matchmaking_pairs_only_within_project(self, clients: list[StarfishClient]):
        pool = f"pool-{unique_session()}"

        a = create_client("a", project=unique_project())
        clients.append(a)
        await a.connect()

        b = create_client("b", project=unique_project())
        clients.append(b)
        await b.connect()

        matched = False

        def on_match(_):
            nonlocal matched
            matched = True

        a.pool_matched.subscribe(on_match)
        b.pool_matched.subscribe(on_match)

        await a.pool_enter(PoolEnterOptions(pool=pool, group_size=2, create=True))
        await b.pool_enter(PoolEnterOptions(pool=pool, group_size=2, create=True))

        await asyncio.sleep(0.8)
        assert matched is False

    async def test_matchmaking_pairs_within_project(self, clients: list[StarfishClient]):
        proj = unique_project()
        pool = f"pool-{unique_session()}"

        a = create_client("a", project=proj)
        clients.append(a)
        await a.connect()

        b = create_client("b", project=proj)
        clients.append(b)
        await b.connect()

        a_match: asyncio.Future = asyncio.get_event_loop().create_future()
        b_match: asyncio.Future = asyncio.get_event_loop().create_future()
        a.pool_matched.subscribe(lambda e: a_match.done() or a_match.set_result(e))
        b.pool_matched.subscribe(lambda e: b_match.done() or b_match.set_result(e))

        await a.pool_enter(PoolEnterOptions(pool=pool, group_size=2, create=True))
        await b.pool_enter(PoolEnterOptions(pool=pool, group_size=2, create=True))

        ma = await asyncio.wait_for(a_match, timeout=3.0)
        mb = await asyncio.wait_for(b_match, timeout=3.0)
        assert ma.pool == pool
        assert mb.pool == pool
