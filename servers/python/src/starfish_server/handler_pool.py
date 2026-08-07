from __future__ import annotations

from typing import TYPE_CHECKING, Any

from .client import Client
from .errors import (
    ERR_POOL_NOT_FOUND,
    ERR_POOL_NOT_MEMBER,
    ERR_POOL_POLICY_NOT_FOUND,
    ERR_POOL_POLICY_REQUIRED,
    ERR_PROJECT_LOCKDOWN,
    create_error_frame,
)
from .pool import Pool
from .pool_broadcast import broadcast_pool_member_joined, broadcast_pool_member_left
from .project_store import MatchmakingPolicy, default_policy, find_policy
from .types import StarfishFrame

if TYPE_CHECKING:
    from .server import StarfishServer


def handle_pool_enter(
    hub: StarfishServer, client: Client, frame: StarfishFrame
) -> None:
    payload = frame.get("payload") or {}

    # Two forms (§7.3): policy-based (a declared policy owns the config) and
    # ad-hoc (the client names the pool and supplies its config). Naming a `pool`
    # selects the ad-hoc form; anything else is policy-based.
    if payload.get("pool") is None:
        _enter_by_policy(hub, client, frame, payload)
        return
    _enter_ad_hoc(hub, client, frame, payload)


def _enter_by_policy(
    hub: StarfishServer, client: Client, frame: StarfishFrame, payload: dict[str, Any]
) -> None:
    """Policy-based entry (§7.3, §7.12): reference a declared policy by name, or
    omit it for the Project's default. The policy owns mode/groupSize/filter."""
    header = frame.get("header", {})

    # Policies are only meaningful in declared Projects; an implicit Project has
    # none, so any policy reference resolves to "not found" / "required".
    config = client.project_config
    policy_name = payload.get("policy")
    policy: MatchmakingPolicy | None = None
    if config is not None:
        policy = (
            find_policy(config, policy_name) if policy_name else default_policy(config)
        )

    if policy is None:
        code = ERR_POOL_POLICY_NOT_FOUND if policy_name else ERR_POOL_POLICY_REQUIRED
        client.send_frame(
            create_error_frame(hub.id_gen, header.get("id", ""), code, "pool", "enter")
        )
        return

    pool = hub.get_or_create_pool(
        policy.name, policy.mode, policy.group_size, client.project
    )
    _admit_member(
        hub,
        client,
        frame,
        pool,
        role=payload.get("role"),
        attributes=payload.get("attributes"),
        filter_val=policy.filter,
    )


def _enter_ad_hoc(
    hub: StarfishServer, client: Client, frame: StarfishFrame, payload: dict[str, Any]
) -> None:
    """Ad-hoc entry (§7.3): the client names the pool and supplies its own
    config. Rejected in a lockdown Project, where only declared policies may be
    used."""
    header = frame.get("header", {})

    if client.project_config is not None and client.project_config.lockdown:
        client.send_frame(
            create_error_frame(
                hub.id_gen, header.get("id", ""), ERR_PROJECT_LOCKDOWN, "pool", "enter"
            )
        )
        return

    pool_name = payload.get("pool")
    if not pool_name:
        client.send_frame(
            create_error_frame(
                hub.id_gen, header.get("id", ""), ERR_POOL_NOT_FOUND, "pool", "enter"
            )
        )
        return

    pool = hub.get_pool(pool_name, client.project)
    if pool is None:
        if not payload.get("create", False):
            client.send_frame(
                create_error_frame(
                    hub.id_gen,
                    header.get("id", ""),
                    ERR_POOL_NOT_FOUND,
                    "pool",
                    "enter",
                )
            )
            return
        pool = hub.get_or_create_pool(
            pool_name,
            payload.get("mode", "auto"),
            payload.get("groupSize", 2),
            client.project,
        )

    _admit_member(
        hub,
        client,
        frame,
        pool,
        role=payload.get("role"),
        attributes=payload.get("attributes"),
        filter_val=payload.get("filter"),
    )


def _admit_member(
    hub: StarfishServer,
    client: Client,
    frame: StarfishFrame,
    pool: Pool,
    role: str | None,
    attributes: dict[str, Any] | None,
    filter_val: dict[str, Any] | None,
) -> None:
    """Shared tail for both entry forms: register the member, reply, announce,
    and run an auto-match if the pool is in auto mode."""
    header = frame.get("header", {})
    attrs = attributes if attributes is not None else {}
    pool.add_member(client.id, role or "member", attrs, filter_val)
    client.pools.add(pool.name)

    response_payload: dict[str, Any] = {
        "status": "ok",
        "pool": pool.name,
        "mode": pool.mode,
        "groupSize": pool.group_size,
    }
    if pool.is_claim_based():
        response_payload["members"] = pool.get_member_list(exclude_id=client.id)

    client.send_frame(
        {
            "header": {
                "id": hub.id_gen.message_id(),
                "resource": "pool",
                "method": "enter",
                "kind": "response",
                "replyTo": header.get("id", ""),
            },
            "payload": response_payload,
        }
    )

    broadcast_pool_member_joined(hub, pool, client.id, attrs)

    if pool.mode == "auto":
        match = pool.try_auto_match(hub.id_gen)
        if match:
            _send_match(hub, pool, match)


def handle_pool_leave(
    hub: StarfishServer, client: Client, frame: StarfishFrame
) -> None:
    header = frame.get("header", {})
    payload = frame.get("payload") or {}

    pool_name = payload.get("pool")
    if not pool_name:
        from .errors import ERR_PROTOCOL_INVALID_FRAME

        client.send_frame(
            create_error_frame(
                hub.id_gen,
                header.get("id", ""),
                ERR_PROTOCOL_INVALID_FRAME,
                "pool",
                "leave",
            )
        )
        return

    pool = hub.get_pool(pool_name, client.project)
    if pool is None or not pool.has_member(client.id):
        client.send_frame(
            create_error_frame(
                hub.id_gen, header.get("id", ""), ERR_POOL_NOT_MEMBER, "pool", "leave"
            )
        )
        return

    broadcast_pool_member_left(hub, pool, client.id, "left")
    pool.remove_member(client.id)
    client.pools.discard(pool_name)

    if pool.is_empty:
        hub.remove_pool(pool_name, client.project)

    client.send_frame(
        {
            "header": {
                "id": hub.id_gen.message_id(),
                "resource": "pool",
                "method": "leave",
                "kind": "response",
                "replyTo": header.get("id", ""),
            },
            "payload": {"status": "ok", "pool": pool_name},
        }
    )


def _send_match(hub: StarfishServer, pool: Pool, match: Any) -> None:
    from .pool import MatchResult

    assert isinstance(match, MatchResult)

    for peer in match.peers:
        client = hub.get_client(peer["id"])
        if client:
            client.pools.discard(pool.name)
            # Each member sees the other members of the group, not itself.
            other_peers = [p for p in match.peers if p["id"] != peer["id"]]
            client.send_frame(
                {
                    "header": {
                        "id": hub.id_gen.message_id(),
                        "resource": "pool",
                        "method": "matched",
                        "kind": "event",
                    },
                    "payload": {
                        "pool": pool.name,
                        "session": match.session,
                        "peers": other_peers,
                    },
                }
            )
