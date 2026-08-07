"""Integration tests: error handling (session.not_found, client.not_found)."""

from __future__ import annotations

import asyncio

import pytest

from starfish import JoinOptions, StarfishClient, StarfishFrame
from starfish.pending import StarfishRequestError

from .conftest import create_client, unique_session


async def _wait(predicate, timeout: float = 3.0, interval: float = 0.05) -> bool:
    elapsed = 0.0
    while elapsed < timeout:
        if predicate():
            return True
        await asyncio.sleep(interval)
        elapsed += interval
    return False


@pytest.mark.asyncio
class TestErrorHandling:
    async def test_join_nonexistent_session_raises_session_not_found(
        self, clients: list[StarfishClient]
    ):
        client = create_client("joiner")
        clients.append(client)
        await client.connect()

        with pytest.raises(StarfishRequestError) as excinfo:
            await client.join(unique_session(), JoinOptions(create=False))

        assert excinfo.value.code == "session.not_found"

    async def test_send_to_nonexistent_client_yields_client_not_found(
        self, clients: list[StarfishClient]
    ):
        session = unique_session()
        client = create_client("sender")
        clients.append(client)
        await client.connect()
        await client.join(session, JoinOptions(create=True))

        # send is fire-and-forget: the server's error reply arrives as an
        # unmatched frame on the event stream rather than a raised exception.
        errors: list[StarfishFrame] = []
        client.on(
            lambda f: errors.append(f) if (f.payload or {}).get("status") == "error" else None
        )

        await client.send("nonexistent_client_id", {"data": "test"})

        assert await _wait(lambda: len(errors) > 0)
        assert errors[0].payload["error"]["code"] == "client.not_found"
