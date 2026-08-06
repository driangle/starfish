from __future__ import annotations

import asyncio
from typing import TYPE_CHECKING, Any

from .pool import PoolPolicyEnterOptions
from .session import JoinOptions
from .types import ConnectionState, StarfishFrame

if TYPE_CHECKING:
    from .client import StarfishClient


async def join_project(
    client: StarfishClient,
    project: str,
    *,
    policy: str | None = None,
    attributes: dict[str, Any] | None = None,
) -> StarfishFrame:
    """Join a Project and land in a session in one call (spec 7.12) — the "join a
    Project, not a Session" ergonomic. Connects (declaring ``project``) if not
    already connected, enters the named policy (or the Project's default policy
    when ``policy`` is omitted), waits for the server to match and mint a session,
    then joins it. Returns the ``session/join`` response.

    This awaits a match, so it is meant for ``auto`` policies. Interactive
    policies (claim/mutual/propose/delegated) should use ``pool_enter`` plus the
    explicit claim/assign flow.
    """
    if client.connection_state.value != ConnectionState.CONNECTED:
        await client.connect(project)

    matched: asyncio.Future = asyncio.get_event_loop().create_future()
    # Subscribe before entering so an immediate match isn't missed.
    unsubscribe = client.pool_matched.subscribe(
        lambda event: matched.done() or matched.set_result(event)
    )
    try:
        await client.pool_enter(PoolPolicyEnterOptions(policy=policy, attributes=attributes))
        result = await matched
    finally:
        unsubscribe()

    # The matched session is minted at match time but created lazily on first
    # join, so ``create`` makes this create-or-join: whichever matched member
    # joins first opens the session, the rest join it (spec 7.9).
    return await client.join(result.session, JoinOptions(create=True))
