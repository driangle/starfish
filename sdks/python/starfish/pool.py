from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .connection import Connection
from .emitter import EventStream, Observable
from .id import next_id
from .types import StarfishFrame, StarfishHeader


@dataclass
class PoolEnterOptions:
    """Ad-hoc (legacy) enter: the client names the pool and supplies its config
    (spec 7.3). Works in implicit and non-lockdown declared Projects; rejected
    with ``project.lockdown`` in a locked-down Project."""

    pool: str
    # Send create only when set. An omitted create is not-create server-side
    # (spec 7.3); the SDK MUST NOT default it to true.
    create: bool | None = None
    mode: str = "auto"
    group_size: int = 2
    role: str | None = None
    attributes: dict[str, Any] | None = None
    filter: dict[str, Any] | None = None


@dataclass
class PoolPolicyEnterOptions:
    """Policy-based enter: reference a declared matchmaking policy by name (or
    omit it to use the Project's default policy). The policy owns
    ``mode``/``group_size``/``filter``, so the client cannot set them
    (spec 7.3, 26.4)."""

    policy: str | None = None
    role: str | None = None
    attributes: dict[str, Any] | None = None


@dataclass
class PoolMember:
    id: str
    attributes: dict[str, Any] = field(default_factory=dict)


@dataclass
class PoolMatchResult:
    pool: str
    session: str
    peers: list[PoolMember]


@dataclass
class PoolEnteredResult:
    pool: str
    mode: str
    group_size: int
    members: list[PoolMember] = field(default_factory=list)


class Pool:
    def __init__(self, connection: Connection) -> None:
        self._connection = connection
        self._member_observables: dict[str, Observable[list[PoolMember]]] = {}
        self.matched: EventStream[PoolMatchResult] = EventStream()

    async def enter(self, options: PoolEnterOptions | PoolPolicyEnterOptions) -> PoolEnteredResult:
        """Enter a pool to be matched into a session (spec 7.3). Two forms:
        **ad-hoc** :class:`PoolEnterOptions` (client-named pool + config; implicit
        / non-lockdown Projects) and **policy-based** :class:`PoolPolicyEnterOptions`
        (references a declared policy, or the Project default; the policy owns
        ``mode``/``group_size``/``filter``, spec 26.4). On an error response the
        server-sent :class:`~starfish.pending.StarfishRequestError` propagates
        (e.g. ``pool.policy_not_found``, ``pool.policy_required``,
        ``project.lockdown``)."""
        if isinstance(options, PoolPolicyEnterOptions):
            payload = self._policy_payload(options)
            default_mode = "auto"
            default_group_size = 0
        else:
            payload = self._ad_hoc_payload(options)
            default_mode = options.mode
            default_group_size = options.group_size

        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("pool"),
                resource="pool",
                method="enter",
                kind="request",
            ),
            payload=payload,
        )

        response = await self._connection.send_and_wait(frame)
        resp_payload = response.payload or {}

        members_data: list[dict[str, Any]] = resp_payload.get("members", [])
        members = [PoolMember(id=m["id"], attributes=m.get("attributes", {})) for m in members_data]

        # The default-policy form omits the pool name; the server resolves and
        # echoes it in the response, so members/events route under that name.
        pool_name = resp_payload.get("pool")
        if pool_name:
            obs = self._member_observables.get(pool_name)
            if not obs:
                obs = Observable(members)
                self._member_observables[pool_name] = obs
            else:
                obs.set(members)

        return PoolEnteredResult(
            pool=pool_name or "",
            mode=resp_payload.get("mode", default_mode),
            group_size=resp_payload.get("groupSize", default_group_size),
            members=members,
        )

    @staticmethod
    def _ad_hoc_payload(options: PoolEnterOptions) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "pool": options.pool,
            "groupSize": options.group_size,
        }
        # Send create only when the caller sets it. An omitted create is
        # not-create server-side (spec 7.3); the SDK MUST NOT default it to true.
        if options.create is not None:
            payload["create"] = options.create
        if options.mode != "auto":
            payload["mode"] = options.mode
        if options.role is not None:
            payload["role"] = options.role
        if options.attributes is not None:
            payload["attributes"] = options.attributes
        if options.filter is not None:
            payload["filter"] = options.filter
        return payload

    @staticmethod
    def _policy_payload(options: PoolPolicyEnterOptions) -> dict[str, Any]:
        payload: dict[str, Any] = {}
        if options.policy is not None:
            payload["policy"] = options.policy
        if options.role is not None:
            payload["role"] = options.role
        if options.attributes is not None:
            payload["attributes"] = options.attributes
        return payload

    async def leave(self, pool: str) -> None:
        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("pool"),
                resource="pool",
                method="leave",
                kind="request",
            ),
            payload={"pool": pool},
        )
        await self._connection.send(frame)

    async def claim(self, pool: str, target: str) -> None:
        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("pool"),
                resource="pool",
                method="claim",
                kind="request",
            ),
            payload={"pool": pool, "target": target},
        )
        await self._connection.send(frame)

    async def accept(self, pool: str, from_: str) -> None:
        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("pool"),
                resource="pool",
                method="accept",
                kind="request",
            ),
            payload={"pool": pool, "from": from_},
        )
        await self._connection.send(frame)

    async def reject(self, pool: str, from_: str) -> None:
        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("pool"),
                resource="pool",
                method="reject",
                kind="request",
            ),
            payload={"pool": pool, "from": from_},
        )
        await self._connection.send(frame)

    async def assign(self, pool: str, groups: list[list[str]]) -> StarfishFrame:
        frame = StarfishFrame(
            header=StarfishHeader(
                id=next_id("pool"),
                resource="pool",
                method="assign",
                kind="request",
            ),
            payload={"pool": pool, "groups": groups},
        )
        return await self._connection.send_and_wait(frame)

    def members(self, pool: str) -> Observable[list[PoolMember]]:
        obs = self._member_observables.get(pool)
        if not obs:
            obs = Observable([])
            self._member_observables[pool] = obs
        return obs

    def handle_frame(self, frame: StarfishFrame) -> None:
        if frame.header.resource != "pool" or frame.header.kind != "event":
            return

        payload = frame.payload or {}

        if frame.header.method == "matched":
            peers_data: list[dict[str, Any]] = payload.get("peers", [])
            result = PoolMatchResult(
                pool=payload["pool"],
                session=payload["session"],
                peers=[
                    PoolMember(id=p["id"], attributes=p.get("attributes", {})) for p in peers_data
                ],
            )
            self.matched.emit(result)

        elif frame.header.method == "member-joined":
            pool_name = payload.get("pool", "")
            member_data = payload.get("member", {})
            member = PoolMember(
                id=member_data["id"],
                attributes=member_data.get("attributes", {}),
            )
            obs = self._member_observables.get(pool_name)
            if obs:
                current = list(obs.value)
                current.append(member)
                obs.set(current)

        elif frame.header.method == "member-left":
            pool_name = payload.get("pool", "")
            member_id = payload.get("memberId", "")
            obs = self._member_observables.get(pool_name)
            if obs:
                current = [m for m in obs.value if m.id != member_id]
                obs.set(current)
