"""Integration tests: pool matchmaking (spec 7).

End-to-end conformance for the five pool matchmaking modes, member-visibility
rules, error codes, lifecycle, policy-based entry, and resume -- exercised
through the public SDK against a running server. These cannot inspect server
internals, so behavior is asserted purely through client-observable state:
``pool_matched``, ``pool_members``, the raw frame stream (``client.on``), and
raised ``StarfishRequestError``s.

Member-event visibility differs by mode: auto emits none; claim/mutual/propose
broadcast to all members; delegated only to the matchmaker-role client.

This suite is server-agnostic (``conftest.SERVER_URL`` selects the target) and is
run against both the Go and TypeScript servers via the CI matrix. No behavioral
differences between the two servers were observed -- error codes, member-event
timing, and match semantics are identical, so no server-specific branches are
needed here.
"""

from __future__ import annotations

import asyncio

import pytest

from starfish import (
    PoolEnterOptions,
    PoolPolicyEnterOptions,
    StarfishClient,
    StarfishRequestError,
)

from .conftest import create_client, has_control_plane, provision_project, unique_project
from .pool_helpers import (
    SHORT_TIMEOUT,
    collect_pool_frames,
    count_pool_frames,
    first_matched,
    member_ids,
    next_pool_error,
    next_pool_frame,
    next_pool_response,
    peer_ids,
    settled_false,
    unique_pool,
    wait_for,
)


async def _client(clients: list[StarfishClient], name: str = "pool-test") -> StarfishClient:
    """Create, track for cleanup, and connect a fresh client."""
    client = create_client(name)
    clients.append(client)
    await client.connect()
    return client


@pytest.mark.asyncio
class TestPoolAutoMode:
    async def test_fifo_pair_match(self, clients: list[StarfishClient]):
        pool = unique_pool()
        a = await _client(clients, "auto-a")
        b = await _client(clients, "auto-b")

        match_a = first_matched(a)
        match_b = first_matched(b)

        await a.pool_enter(PoolEnterOptions(pool=pool, mode="auto", group_size=2, create=True))
        await b.pool_enter(PoolEnterOptions(pool=pool, mode="auto", group_size=2, create=True))

        ra, rb = await asyncio.wait_for(asyncio.gather(match_a, match_b), timeout=5.0)

        assert ra.pool == pool
        assert isinstance(ra.session, str) and len(ra.session) > 0
        assert ra.session == rb.session
        assert b.client_id in peer_ids(ra.peers)
        assert a.client_id in peer_ids(rb.peers)

    async def test_filter_match(self, clients: list[StarfishClient]):
        pool = unique_pool()
        host = await _client(clients, "host")
        spectator = await _client(clients, "spectator")
        guest = await _client(clients, "guest")

        match_host = first_matched(host)
        match_guest = first_matched(guest)
        spectator_matched = {"v": False}
        spectator.pool_matched.subscribe(lambda _e: spectator_matched.__setitem__("v", True))

        # host wants a guest; spectator wants a host but is neither party's target.
        await host.pool_enter(
            PoolEnterOptions(
                pool=pool,
                mode="auto",
                group_size=2,
                create=True,
                attributes={"role": "host"},
                filter={"role": "guest"},
            )
        )
        await spectator.pool_enter(
            PoolEnterOptions(
                pool=pool,
                mode="auto",
                group_size=2,
                create=True,
                attributes={"role": "spectator"},
                filter={"role": "host"},
            )
        )

        # host + spectator cannot pair (spectator is not a guest), so no match yet.
        assert await settled_false(match_host) is True

        # guest completes the mutually-compatible host/guest pair.
        await guest.pool_enter(
            PoolEnterOptions(
                pool=pool,
                mode="auto",
                group_size=2,
                create=True,
                attributes={"role": "guest"},
                filter={"role": "host"},
            )
        )

        r_host, r_guest = await asyncio.wait_for(
            asyncio.gather(match_host, match_guest), timeout=5.0
        )
        assert r_host.session == r_guest.session
        assert guest.client_id in peer_ids(r_host.peers)
        assert spectator_matched["v"] is False

    async def test_filter_mismatch_blocks_match_and_member_events(
        self, clients: list[StarfishClient]
    ):
        pool = unique_pool()
        a = await _client(clients, "auto-a")
        b = await _client(clients, "auto-b")

        match_a = first_matched(a)
        match_b = first_matched(b)
        joined_a = count_pool_frames(a, "member-joined")
        joined_b = count_pool_frames(b, "member-joined")

        # Incompatible @self filters: each only matches peers sharing its language.
        await a.pool_enter(
            PoolEnterOptions(
                pool=pool,
                mode="auto",
                group_size=2,
                create=True,
                attributes={"language": "en"},
                filter={"language": "@self"},
            )
        )
        await b.pool_enter(
            PoolEnterOptions(
                pool=pool,
                mode="auto",
                group_size=2,
                create=True,
                attributes={"language": "fr"},
                filter={"language": "@self"},
            )
        )

        assert await settled_false(match_a) is True
        assert await settled_false(match_b) is True
        # auto mode never surfaces member visibility.
        assert joined_a["count"] == 0
        assert joined_b["count"] == 0

    async def test_member_invisibility(self, clients: list[StarfishClient]):
        pool = unique_pool()
        a = await _client(clients, "auto-a")
        b = await _client(clients, "auto-b")

        joined_a = count_pool_frames(a, "member-joined")

        # group_size 3 with only two present: they wait, so no immediate match.
        await a.pool_enter(PoolEnterOptions(pool=pool, mode="auto", group_size=3, create=True))
        await b.pool_enter(PoolEnterOptions(pool=pool, mode="auto", group_size=3, create=True))

        await asyncio.sleep(SHORT_TIMEOUT)

        assert joined_a["count"] == 0
        assert a.pool_members(pool).value == []
        assert b.pool_members(pool).value == []


@pytest.mark.asyncio
class TestPoolClaimMode:
    async def test_immediate_match_exposes_roster(self, clients: list[StarfishClient]):
        pool = unique_pool()
        a = await _client(clients, "claim-a")
        b = await _client(clients, "claim-b")

        await a.pool_enter(PoolEnterOptions(pool=pool, mode="claim", group_size=2, create=True))

        # The second joiner sees the existing member in its enter-response roster.
        result_b = await b.pool_enter(
            PoolEnterOptions(pool=pool, mode="claim", group_size=2, create=True)
        )
        assert a.client_id in member_ids(result_b.members)
        assert a.client_id in member_ids(b.pool_members(pool).value)

        match_a = first_matched(a)
        match_b = first_matched(b)
        await a.pool_claim(pool, b.client_id)

        ra, rb = await asyncio.wait_for(asyncio.gather(match_a, match_b), timeout=5.0)
        assert ra.session == rb.session
        assert len(ra.session) > 0

    async def test_member_visibility_join_and_matched_departure(
        self, clients: list[StarfishClient]
    ):
        pool = unique_pool()
        a = await _client(clients, "claim-a")
        b = await _client(clients, "claim-b")
        c = await _client(clients, "claim-c")

        await a.pool_enter(PoolEnterOptions(pool=pool, mode="claim", group_size=2, create=True))

        # a's roster grows as b then c join (pool.member-joined).
        await b.pool_enter(PoolEnterOptions(pool=pool, mode="claim", group_size=2, create=True))
        assert await wait_for(lambda: b.client_id in member_ids(a.pool_members(pool).value))

        await c.pool_enter(PoolEnterOptions(pool=pool, mode="claim", group_size=2, create=True))
        assert await wait_for(lambda: a.client_id in member_ids(c.pool_members(pool).value))

        # When a claims b, the remaining member c sees both leave with reason "matched".
        departures = collect_pool_frames(c, "member-left", 2)
        await a.pool_claim(pool, b.client_id)

        frames = await asyncio.wait_for(departures, timeout=5.0)
        left_ids = sorted(f.payload["memberId"] for f in frames)
        assert left_ids == sorted([a.client_id, b.client_id])
        for frame in frames:
            assert frame.payload["reason"] == "matched"

    async def test_member_left_reason_left(self, clients: list[StarfishClient]):
        pool = unique_pool()
        a = await _client(clients, "claim-a")
        b = await _client(clients, "claim-b")

        await a.pool_enter(PoolEnterOptions(pool=pool, mode="claim", group_size=2, create=True))
        await b.pool_enter(PoolEnterOptions(pool=pool, mode="claim", group_size=2, create=True))
        assert await wait_for(lambda: b.client_id in member_ids(a.pool_members(pool).value))

        left = collect_pool_frames(a, "member-left", 1)
        await b.pool_leave(pool)

        frames = await asyncio.wait_for(left, timeout=5.0)
        assert frames[0].payload["memberId"] == b.client_id
        assert frames[0].payload["reason"] == "left"


@pytest.mark.asyncio
class TestPoolMutualMode:
    async def test_pending_then_matched(self, clients: list[StarfishClient]):
        pool = unique_pool()
        a = await _client(clients, "mutual-a")
        b = await _client(clients, "mutual-b")

        await a.pool_enter(PoolEnterOptions(pool=pool, mode="mutual", group_size=2, create=True))
        await b.pool_enter(PoolEnterOptions(pool=pool, mode="mutual", group_size=2, create=True))

        a_matched = {"v": False}
        a.pool_matched.subscribe(lambda _e: a_matched.__setitem__("v", True))

        # a's claim is acknowledged as pending (fire-and-forget ack on the frame stream).
        pending = next_pool_response(a, "claim")
        await a.pool_claim(pool, b.client_id)
        ack = await asyncio.wait_for(pending, timeout=5.0)
        assert ack.payload["status"] == "pending"
        assert ack.payload["target"] == b.client_id
        assert a_matched["v"] is False

        # b claims a back -> both match.
        match_a = first_matched(a)
        match_b = first_matched(b)
        await b.pool_claim(pool, a.client_id)

        ra, rb = await asyncio.wait_for(asyncio.gather(match_a, match_b), timeout=5.0)
        assert ra.session == rb.session


@pytest.mark.asyncio
class TestPoolProposeMode:
    async def test_accept_flow(self, clients: list[StarfishClient]):
        pool = unique_pool()
        a = await _client(clients, "propose-a")
        b = await _client(clients, "propose-b")

        await a.pool_enter(
            PoolEnterOptions(
                pool=pool,
                mode="propose",
                group_size=2,
                create=True,
                attributes={"name": "alice"},
            )
        )
        await b.pool_enter(PoolEnterOptions(pool=pool, mode="propose", group_size=2, create=True))

        proposal = next_pool_frame(b, "proposal")
        await a.pool_claim(pool, b.client_id)

        prop = await asyncio.wait_for(proposal, timeout=5.0)
        assert prop.payload["from"] == a.client_id
        assert prop.payload["attributes"]["name"] == "alice"

        match_a = first_matched(a)
        match_b = first_matched(b)
        await b.pool_accept(pool, a.client_id)

        ra, rb = await asyncio.wait_for(asyncio.gather(match_a, match_b), timeout=5.0)
        assert ra.session == rb.session

    async def test_reject_flow(self, clients: list[StarfishClient]):
        pool = unique_pool()
        a = await _client(clients, "propose-a")
        b = await _client(clients, "propose-b")

        await a.pool_enter(PoolEnterOptions(pool=pool, mode="propose", group_size=2, create=True))
        await b.pool_enter(PoolEnterOptions(pool=pool, mode="propose", group_size=2, create=True))
        assert await wait_for(lambda: b.client_id in member_ids(a.pool_members(pool).value))

        matched = {"a": False, "b": False}
        a.pool_matched.subscribe(lambda _e: matched.__setitem__("a", True))
        b.pool_matched.subscribe(lambda _e: matched.__setitem__("b", True))

        proposal = next_pool_frame(b, "proposal")
        rejected = next_pool_frame(a, "claim-rejected")
        await a.pool_claim(pool, b.client_id)
        await asyncio.wait_for(proposal, timeout=5.0)
        await b.pool_reject(pool, a.client_id)

        rej = await asyncio.wait_for(rejected, timeout=5.0)
        assert rej.payload["target"] == b.client_id

        # Neither matched, and both remain pool members.
        await asyncio.sleep(SHORT_TIMEOUT)
        assert matched["a"] is False
        assert matched["b"] is False
        assert b.client_id in member_ids(a.pool_members(pool).value)
        assert a.client_id in member_ids(b.pool_members(pool).value)


@pytest.mark.asyncio
class TestPoolDelegatedMode:
    async def test_matchmaker_assigns(self, clients: list[StarfishClient]):
        pool = unique_pool()
        mm = await _client(clients, "matchmaker")
        a = await _client(clients, "delegated-a")
        b = await _client(clients, "delegated-b")

        await mm.pool_enter(
            PoolEnterOptions(
                pool=pool, mode="delegated", group_size=2, role="matchmaker", create=True
            )
        )
        await a.pool_enter(PoolEnterOptions(pool=pool, mode="delegated", group_size=2, create=True))
        await b.pool_enter(PoolEnterOptions(pool=pool, mode="delegated", group_size=2, create=True))

        # Only the matchmaker sees the two members join; regular members see nobody.
        assert await wait_for(lambda: len(member_ids(mm.pool_members(pool).value)) == 2)
        assert sorted(member_ids(mm.pool_members(pool).value)) == sorted([a.client_id, b.client_id])
        assert a.pool_members(pool).value == []
        assert b.pool_members(pool).value == []

        match_a = first_matched(a)
        match_b = first_matched(b)
        assigned = await asyncio.wait_for(
            mm.pool_assign(pool, [[a.client_id, b.client_id]]), timeout=5.0
        )

        # The matchmaker's assign response is the pool.assigned acknowledgement.
        matched = assigned.payload["matched"]
        assert isinstance(matched, list)
        assert len(matched[0]["session"]) > 0
        assert a.client_id in matched[0]["group"]
        assert b.client_id in matched[0]["group"]

        ra, rb = await asyncio.wait_for(asyncio.gather(match_a, match_b), timeout=5.0)
        assert ra.session == rb.session


@pytest.mark.asyncio
class TestPoolErrorCodes:
    async def test_not_found_on_create_false(self, clients: list[StarfishClient]):
        a = await _client(clients, "err")
        with pytest.raises(StarfishRequestError) as exc:
            await a.pool_enter(
                PoolEnterOptions(pool=unique_pool(), mode="auto", group_size=2, create=False)
            )
        assert exc.value.code == "pool.not_found"

    async def test_not_member_on_leave_never_entered(self, clients: list[StarfishClient]):
        pool = unique_pool()
        a = await _client(clients, "err-a")
        b = await _client(clients, "err-b")

        # a creates the pool so it exists; b never enters it.
        await a.pool_enter(PoolEnterOptions(pool=pool, mode="claim", group_size=2, create=True))

        error = next_pool_error(b)
        await b.pool_leave(pool)
        assert (await asyncio.wait_for(error, timeout=5.0))["code"] == "pool.not_member"

    async def test_mode_mismatch_on_claim_in_auto(self, clients: list[StarfishClient]):
        pool = unique_pool()
        a = await _client(clients, "err-a")
        b = await _client(clients, "err-b")

        await a.pool_enter(PoolEnterOptions(pool=pool, mode="auto", group_size=3, create=True))
        await b.pool_enter(PoolEnterOptions(pool=pool, mode="auto", group_size=3, create=True))

        error = next_pool_error(a)
        await a.pool_claim(pool, b.client_id)
        assert (await asyncio.wait_for(error, timeout=5.0))["code"] == "pool.mode_mismatch"

    async def test_target_not_found_on_claim(self, clients: list[StarfishClient]):
        pool = unique_pool()
        a = await _client(clients, "err")

        await a.pool_enter(PoolEnterOptions(pool=pool, mode="claim", group_size=2, create=True))

        error = next_pool_error(a)
        await a.pool_claim(pool, "nonexistent-client-id")
        assert (await asyncio.wait_for(error, timeout=5.0))["code"] == "pool.target_not_found"

    async def test_invalid_group_on_assign(self, clients: list[StarfishClient]):
        pool = unique_pool()
        mm = await _client(clients, "matchmaker")
        a = await _client(clients, "err-a")

        await mm.pool_enter(
            PoolEnterOptions(
                pool=pool, mode="delegated", group_size=2, role="matchmaker", create=True
            )
        )
        await a.pool_enter(PoolEnterOptions(pool=pool, mode="delegated", group_size=2, create=True))
        assert await wait_for(lambda: a.client_id in member_ids(mm.pool_members(pool).value))

        with pytest.raises(StarfishRequestError) as exc:
            await mm.pool_assign(pool, [[a.client_id]])
        assert exc.value.code == "pool.invalid_group"

    async def test_role_required_on_non_matchmaker_assign(self, clients: list[StarfishClient]):
        pool = unique_pool()
        mm = await _client(clients, "matchmaker")
        a = await _client(clients, "err-a")
        b = await _client(clients, "err-b")

        await mm.pool_enter(
            PoolEnterOptions(
                pool=pool, mode="delegated", group_size=2, role="matchmaker", create=True
            )
        )
        await a.pool_enter(PoolEnterOptions(pool=pool, mode="delegated", group_size=2, create=True))
        await b.pool_enter(PoolEnterOptions(pool=pool, mode="delegated", group_size=2, create=True))

        with pytest.raises(StarfishRequestError) as exc:
            await a.pool_assign(pool, [[a.client_id, b.client_id]])
        assert exc.value.code == "pool.role_required"

    # The protocol has no pool.already_matched: a matched member is removed from
    # the pool, so a later claim by it fails membership first. This pins that
    # observable behavior (re-claim after a match -> pool.not_member).
    async def test_reclaim_after_match_is_not_member(self, clients: list[StarfishClient]):
        pool = unique_pool()
        a = await _client(clients, "claim-a")
        b = await _client(clients, "claim-b")
        c = await _client(clients, "claim-c")

        for client in (a, b, c):
            await client.pool_enter(
                PoolEnterOptions(pool=pool, mode="claim", group_size=2, create=True)
            )
        assert await wait_for(lambda: len(member_ids(a.pool_members(pool).value)) >= 2)

        match_a = first_matched(a)
        await a.pool_claim(pool, b.client_id)
        await asyncio.wait_for(match_a, timeout=5.0)

        # a was removed from the pool on match; claiming again is not-a-member.
        error = next_pool_error(a)
        await a.pool_claim(pool, c.client_id)
        assert (await asyncio.wait_for(error, timeout=5.0))["code"] == "pool.not_member"


@pytest.mark.asyncio
class TestPoolPolicyErrors:
    # Policy-based entry against an implicit Project (no declared policies): the
    # two policy error codes are reachable without provisioning a Project.
    async def test_policy_not_found(self, clients: list[StarfishClient]):
        a = await _client(clients, "policy-err")
        with pytest.raises(StarfishRequestError) as exc:
            await a.pool_enter(PoolPolicyEnterOptions(policy="does-not-exist"))
        assert exc.value.code == "pool.policy_not_found"

    async def test_policy_required_when_no_default(self, clients: list[StarfishClient]):
        a = await _client(clients, "policy-err")
        with pytest.raises(StarfishRequestError) as exc:
            await a.pool_enter(PoolPolicyEnterOptions())
        assert exc.value.code == "pool.policy_required"


@pytest.mark.asyncio
class TestPoolLifecycle:
    async def test_pool_destroyed_when_last_member_leaves(self, clients: list[StarfishClient]):
        pool = unique_pool()
        a = await _client(clients, "life-a")
        b = await _client(clients, "life-b")

        await a.pool_enter(PoolEnterOptions(pool=pool, mode="auto", group_size=2, create=True))
        await a.pool_leave(pool)

        # Give the leave time to reach the server and tear the empty pool down.
        await asyncio.sleep(0.2)

        with pytest.raises(StarfishRequestError) as exc:
            await b.pool_enter(PoolEnterOptions(pool=pool, mode="auto", group_size=2, create=False))
        assert exc.value.code == "pool.not_found"


# Resume is optional (mirrors test_resume.py). A member is retained server-side
# for the resume window (default 30s), so a peer never sees it leave across a
# disconnect + resume within that window. The window-expiry branch (member-left
# with reason "timeout") is not exercised here to keep the suite fast.
@pytest.mark.asyncio
class TestPoolResume:
    async def test_membership_preserved_across_disconnect_resume(
        self, clients: list[StarfishClient]
    ):
        pool = unique_pool()
        a = await _client(clients, "resume-a")
        b = await _client(clients, "resume-b")

        await a.pool_enter(PoolEnterOptions(pool=pool, mode="claim", group_size=2, create=True))
        await b.pool_enter(PoolEnterOptions(pool=pool, mode="claim", group_size=2, create=True))
        assert await wait_for(lambda: a.client_id in member_ids(b.pool_members(pool).value))

        b_saw_leave = {"v": False}

        def on_frame(frame):
            if frame.header.resource == "pool" and frame.header.method == "member-left":
                b_saw_leave["v"] = True

        b.on(on_frame)

        # a drops without leaving, then resumes with its stored token (within window).
        original_id = a.client_id
        await a.disconnect()
        await asyncio.sleep(SHORT_TIMEOUT)
        await a.connect()
        assert a.client_id == original_id

        # b never saw a leave, and still lists a as a member.
        assert b_saw_leave["v"] is False
        assert original_id in member_ids(b.pool_members(pool).value)


@pytest.fixture
async def policy_project():
    """Provision a declared Project with a default 'duos' auto policy via the
    control plane. Requires the server to expose the control-plane API."""
    project = unique_project()
    ok = await asyncio.to_thread(
        provision_project,
        project,
        [{"name": "duos", "mode": "auto", "groupSize": 2, "default": True}],
    )
    assert ok, "failed to provision policy Project via control plane"
    return project


# Policy-based matchmaking requires the control plane to provision a declared
# Project; skipped when the server was not started with a management key.
@pytest.mark.skipif(not has_control_plane, reason="control plane not exposed")
@pytest.mark.asyncio
class TestPoolPolicyEntry:
    async def test_named_policy_matches_with_no_client_config(
        self, clients: list[StarfishClient], policy_project: str
    ):
        a = create_client("policy-a", project=policy_project)
        b = create_client("policy-b", project=policy_project)
        clients.extend([a, b])

        # join_project connects (declaring the Project), enters the named policy,
        # awaits the match, and joins the minted session.
        ja, jb = await asyncio.wait_for(
            asyncio.gather(
                a.join_project(policy_project, policy="duos"),
                b.join_project(policy_project, policy="duos"),
            ),
            timeout=10.0,
        )

        session_a = ja.header.session
        assert session_a
        assert jb.header.session == session_a
        # The peer roster is populated by a presence event that arrives shortly
        # after the session join completes, so poll rather than assert synchronously.
        assert await wait_for(lambda: b.client_id in [c.id for c in a.peers.value])

    async def test_default_policy_resolution(
        self, clients: list[StarfishClient], policy_project: str
    ):
        a = create_client("default-a", project=policy_project)
        b = create_client("default-b", project=policy_project)
        clients.extend([a, b])

        ja, jb = await asyncio.wait_for(
            asyncio.gather(a.join_project(policy_project), b.join_project(policy_project)),
            timeout=10.0,
        )

        assert ja.header.session
        assert jb.header.session == ja.header.session
