from __future__ import annotations

from unittest.mock import AsyncMock

import pytest

from starfish.connection import Connection
from starfish.pending import StarfishRequestError
from starfish.pool import Pool, PoolEnterOptions, PoolMatchResult, PoolPolicyEnterOptions
from starfish.types import StarfishClientOptions, StarfishFrame, StarfishHeader


def make_connection() -> Connection:
    opts = StarfishClientOptions(server="ws://localhost:8080")
    conn = Connection(opts)
    conn.client_id = "me-123"
    conn.send = AsyncMock()
    conn.send_and_wait = AsyncMock()
    return conn


class TestPoolEnter:
    @pytest.mark.asyncio
    async def test_enter_auto_mode_minimal(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="pool",
                method="enter",
                kind="response",
            ),
            payload={"status": "ok", "pool": "lobby", "mode": "auto", "groupSize": 2},
        )

        pool = Pool(conn)
        result = await pool.enter(PoolEnterOptions(pool="lobby"))

        assert result.pool == "lobby"
        assert result.mode == "auto"
        assert result.group_size == 2
        assert result.members == []

        sent = conn.send_and_wait.call_args[0][0]
        assert sent.header.resource == "pool"
        assert sent.header.method == "enter"
        assert sent.header.kind == "request"
        assert sent.payload["pool"] == "lobby"
        # A bare enter omits create (spec 7.3): the server treats a missing
        # create as false, so enter is join-only unless the caller opts in.
        assert "create" not in sent.payload
        assert sent.payload["groupSize"] == 2
        # auto mode should not include "mode" in payload
        assert "mode" not in sent.payload

    @pytest.mark.asyncio
    async def test_enter_sends_create_when_set(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(id="resp_1", resource="pool", method="enter", kind="response"),
            payload={"status": "ok", "pool": "lobby", "mode": "auto", "groupSize": 2},
        )

        pool = Pool(conn)
        await pool.enter(PoolEnterOptions(pool="lobby", create=True))

        sent = conn.send_and_wait.call_args[0][0]
        assert sent.payload["create"] is True

    @pytest.mark.asyncio
    async def test_enter_claim_mode_with_members(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="pool",
                method="enter",
                kind="response",
            ),
            payload={
                "status": "ok",
                "pool": "lobby",
                "mode": "claim",
                "groupSize": 2,
                "members": [
                    {"id": "client_a", "attributes": {"mood": "calm"}},
                    {"id": "client_b", "attributes": {"mood": "wild"}},
                ],
            },
        )

        pool = Pool(conn)
        result = await pool.enter(PoolEnterOptions(pool="lobby", mode="claim"))

        assert result.mode == "claim"
        assert len(result.members) == 2
        assert result.members[0].id == "client_a"
        assert result.members[0].attributes == {"mood": "calm"}
        assert result.members[1].id == "client_b"

        # members observable should also be populated
        obs = pool.members("lobby")
        assert len(obs.value) == 2

    @pytest.mark.asyncio
    async def test_enter_propagates_server_error(self):
        # An error response is converted to a StarfishRequestError by the pending
        # layer before enter() sees it, so the code surfaces to the caller.
        conn = make_connection()
        conn.send_and_wait.side_effect = StarfishRequestError(
            "Pool does not exist", code="pool.not_found", resource="pool"
        )

        pool = Pool(conn)
        with pytest.raises(StarfishRequestError) as exc_info:
            await pool.enter(PoolEnterOptions(pool="missing", create=False))
        assert exc_info.value.code == "pool.not_found"

    @pytest.mark.asyncio
    async def test_enter_forwards_filter(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="pool",
                method="enter",
                kind="response",
            ),
            payload={"status": "ok", "pool": "lobby", "mode": "auto", "groupSize": 2},
        )

        pool = Pool(conn)
        await pool.enter(
            PoolEnterOptions(
                pool="lobby",
                attributes={"language": "en"},
                filter={"language": "@self"},
            )
        )

        sent = conn.send_and_wait.call_args[0][0]
        assert sent.payload["filter"] == {"language": "@self"}
        assert sent.payload["attributes"] == {"language": "en"}


class TestPolicyEnter:
    @pytest.mark.asyncio
    async def test_named_policy_sends_only_policy_and_attributes(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(id="resp_1", resource="pool", method="enter", kind="response"),
            payload={"status": "ok", "pool": "duos", "mode": "auto", "groupSize": 2},
        )

        pool = Pool(conn)
        result = await pool.enter(
            PoolPolicyEnterOptions(policy="duos", attributes={"language": "en"})
        )

        sent = conn.send_and_wait.call_args[0][0]
        # The policy owns mode/groupSize/filter, so the client sends none of them.
        assert sent.payload == {"policy": "duos", "attributes": {"language": "en"}}
        assert result.pool == "duos"

    @pytest.mark.asyncio
    async def test_default_policy_sends_empty_payload_and_adopts_server_pool(self):
        conn = make_connection()
        # Omitting the policy uses the Project default; the server resolves and
        # echoes the pool name in the response.
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(id="resp_1", resource="pool", method="enter", kind="response"),
            payload={"status": "ok", "pool": "lobby", "mode": "auto", "groupSize": 2},
        )

        pool = Pool(conn)
        result = await pool.enter(PoolPolicyEnterOptions())

        sent = conn.send_and_wait.call_args[0][0]
        assert sent.payload == {}
        assert result.pool == "lobby"

        # The observable is registered under the server-resolved pool so a later
        # matched event routes.
        results: list[PoolMatchResult] = []
        pool.matched.subscribe(results.append)
        pool.handle_frame(
            StarfishFrame(
                header=StarfishHeader(id="evt_1", resource="pool", method="matched", kind="event"),
                payload={"pool": "lobby", "session": "s-1", "peers": []},
            )
        )
        assert len(results) == 1

    @pytest.mark.asyncio
    async def test_policy_enter_propagates_policy_not_found(self):
        conn = make_connection()
        conn.send_and_wait.side_effect = StarfishRequestError(
            "No such policy", code="pool.policy_not_found", resource="pool"
        )

        pool = Pool(conn)
        with pytest.raises(StarfishRequestError) as exc_info:
            await pool.enter(PoolPolicyEnterOptions(policy="missing"))
        assert exc_info.value.code == "pool.policy_not_found"


class TestPoolLeave:
    @pytest.mark.asyncio
    async def test_leave_sends_correct_frame(self):
        conn = make_connection()
        pool = Pool(conn)

        await pool.leave("lobby")

        sent = conn.send.call_args[0][0]
        assert sent.header.resource == "pool"
        assert sent.header.method == "leave"
        assert sent.payload == {"pool": "lobby"}


class TestPoolClaim:
    @pytest.mark.asyncio
    async def test_claim_sends_correct_frame(self):
        conn = make_connection()
        pool = Pool(conn)

        await pool.claim("lobby", "client_b")

        sent = conn.send.call_args[0][0]
        assert sent.header.resource == "pool"
        assert sent.header.method == "claim"
        assert sent.payload == {"pool": "lobby", "target": "client_b"}

    @pytest.mark.asyncio
    async def test_accept_sends_correct_frame(self):
        conn = make_connection()
        pool = Pool(conn)

        await pool.accept("lobby", "client_a")

        sent = conn.send.call_args[0][0]
        assert sent.header.resource == "pool"
        assert sent.header.method == "accept"
        assert sent.payload == {"pool": "lobby", "from": "client_a"}

    @pytest.mark.asyncio
    async def test_reject_sends_correct_frame(self):
        conn = make_connection()
        pool = Pool(conn)

        await pool.reject("lobby", "client_a")

        sent = conn.send.call_args[0][0]
        assert sent.header.resource == "pool"
        assert sent.header.method == "reject"
        assert sent.payload == {"pool": "lobby", "from": "client_a"}


class TestPoolAssign:
    @pytest.mark.asyncio
    async def test_assign_sends_and_returns_response(self):
        conn = make_connection()
        response = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="pool",
                method="assign",
                kind="response",
            ),
            payload={
                "status": "ok",
                "pool": "lobby",
                "matched": [
                    {"group": ["client_a", "client_b"], "session": "s-123"},
                ],
            },
        )
        conn.send_and_wait.return_value = response

        pool = Pool(conn)
        result = await pool.assign("lobby", [["client_a", "client_b"]])

        sent = conn.send_and_wait.call_args[0][0]
        assert sent.header.resource == "pool"
        assert sent.header.method == "assign"
        assert sent.payload == {
            "pool": "lobby",
            "groups": [["client_a", "client_b"]],
        }
        assert result is response


class TestPoolMatched:
    @pytest.mark.asyncio
    async def test_matched_event_fires(self):
        conn = make_connection()
        pool = Pool(conn)

        results: list[PoolMatchResult] = []
        pool.matched.subscribe(results.append)

        pool.handle_frame(
            StarfishFrame(
                header=StarfishHeader(
                    id="evt_1",
                    resource="pool",
                    method="matched",
                    kind="event",
                ),
                payload={
                    "pool": "lobby",
                    "session": "s-abc",
                    "peers": [
                        {"id": "client_a", "attributes": {"mood": "calm"}},
                        {"id": "client_b", "attributes": {}},
                    ],
                },
            )
        )

        assert len(results) == 1
        assert results[0].pool == "lobby"
        assert results[0].session == "s-abc"
        assert len(results[0].peers) == 2
        assert results[0].peers[0].id == "client_a"
        assert results[0].peers[0].attributes == {"mood": "calm"}


class TestPoolMembers:
    @pytest.mark.asyncio
    async def test_members_updates_on_joined(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="pool",
                method="enter",
                kind="response",
            ),
            payload={
                "status": "ok",
                "pool": "lobby",
                "mode": "claim",
                "groupSize": 2,
                "members": [{"id": "client_a", "attributes": {}}],
            },
        )

        pool = Pool(conn)
        await pool.enter(PoolEnterOptions(pool="lobby", mode="claim"))

        obs = pool.members("lobby")
        assert len(obs.value) == 1

        pool.handle_frame(
            StarfishFrame(
                header=StarfishHeader(
                    id="evt_1",
                    resource="pool",
                    method="member-joined",
                    kind="event",
                ),
                payload={
                    "pool": "lobby",
                    "member": {"id": "client_b", "attributes": {"mood": "wild"}},
                },
            )
        )

        assert len(obs.value) == 2
        assert obs.value[1].id == "client_b"
        assert obs.value[1].attributes == {"mood": "wild"}

    @pytest.mark.asyncio
    async def test_members_updates_on_left(self):
        conn = make_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(
                id="resp_1",
                resource="pool",
                method="enter",
                kind="response",
            ),
            payload={
                "status": "ok",
                "pool": "lobby",
                "mode": "claim",
                "groupSize": 2,
                "members": [
                    {"id": "client_a", "attributes": {}},
                    {"id": "client_b", "attributes": {}},
                ],
            },
        )

        pool = Pool(conn)
        await pool.enter(PoolEnterOptions(pool="lobby", mode="claim"))

        obs = pool.members("lobby")
        assert len(obs.value) == 2

        pool.handle_frame(
            StarfishFrame(
                header=StarfishHeader(
                    id="evt_1",
                    resource="pool",
                    method="member-left",
                    kind="event",
                ),
                payload={
                    "pool": "lobby",
                    "memberId": "client_a",
                    "reason": "left",
                },
            )
        )

        assert len(obs.value) == 1
        assert obs.value[0].id == "client_b"
