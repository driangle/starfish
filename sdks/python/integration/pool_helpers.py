"""Shared fixtures and observation helpers for the pool integration suite.

Two error-delivery shapes matter across these tests. Awaited ops (``pool_enter``,
``pool_assign``) raise ``StarfishRequestError`` whose ``.code`` is the server
code. Fire-and-forget ops (``pool_claim``, ``pool_accept``, ``pool_reject``,
``pool_leave``) are sent without waiting, so their error/ack replies surface only
on the generic frame stream (``client.on``), never as a raised exception --
``next_pool_error`` observes them there.
"""

from __future__ import annotations

import asyncio
from typing import Any

from starfish import PoolMatchResult, PoolMember, StarfishClient, StarfishFrame

from .conftest import unique_session

# Negative-assertion window: how long to wait before concluding no event fired.
SHORT_TIMEOUT = 0.7


def unique_pool() -> str:
    return f"pool-{unique_session()}"


def peer_ids(peers: list[PoolMember]) -> list[str]:
    return [p.id for p in peers]


def member_ids(members: list[PoolMember]) -> list[str]:
    return [m.id for m in members]


def _future() -> asyncio.Future:
    return asyncio.get_event_loop().create_future()


def first_matched(client: StarfishClient) -> asyncio.Future[PoolMatchResult]:
    """A future resolving with the client's first ``pool.matched`` event."""
    future: asyncio.Future[PoolMatchResult] = _future()

    def on_matched(result: PoolMatchResult) -> None:
        if not future.done():
            off()
            future.set_result(result)

    off = client.pool_matched.subscribe(on_matched)
    return future


def next_pool_frame(client: StarfishClient, method: str) -> asyncio.Future[StarfishFrame]:
    """A future resolving with the next raw pool frame of a given method."""
    future: asyncio.Future[StarfishFrame] = _future()

    def on_frame(frame: StarfishFrame) -> None:
        if frame.header.resource == "pool" and frame.header.method == method and not future.done():
            off()
            future.set_result(frame)

    off = client.on(on_frame)
    return future


def next_pool_response(client: StarfishClient, method: str) -> asyncio.Future[StarfishFrame]:
    """A future resolving with the next pool *response* frame for a fire-and-forget
    op (e.g. a mutual-mode "pending" claim ack), matched by method."""
    future: asyncio.Future[StarfishFrame] = _future()

    def on_frame(frame: StarfishFrame) -> None:
        if (
            frame.header.resource == "pool"
            and frame.header.method == method
            and frame.header.kind == "response"
            and not future.done()
        ):
            off()
            future.set_result(frame)

    off = client.on(on_frame)
    return future


def next_pool_error(client: StarfishClient) -> asyncio.Future[dict[str, Any]]:
    """A future resolving with the error payload of the next pool error response.
    Fire-and-forget ops surface failures here rather than as a raised exception."""
    future: asyncio.Future[dict[str, Any]] = _future()

    def on_frame(frame: StarfishFrame) -> None:
        payload = frame.payload or {}
        error = payload.get("error")
        if (
            frame.header.resource == "pool"
            and payload.get("status") == "error"
            and error
            and not future.done()
        ):
            off()
            future.set_result(error)

    off = client.on(on_frame)
    return future


def collect_pool_frames(
    client: StarfishClient, method: str, count: int
) -> asyncio.Future[list[StarfishFrame]]:
    """A future resolving once ``count`` raw pool frames of a given method arrive."""
    frames: list[StarfishFrame] = []
    future: asyncio.Future[list[StarfishFrame]] = _future()

    def on_frame(frame: StarfishFrame) -> None:
        if frame.header.resource == "pool" and frame.header.method == method:
            frames.append(frame)
            if len(frames) >= count and not future.done():
                off()
                future.set_result(frames)

    off = client.on(on_frame)
    return future


def count_pool_frames(client: StarfishClient, method: str) -> dict[str, int]:
    """A live counter of raw pool frames of a given method."""
    counter = {"count": 0}

    def on_frame(frame: StarfishFrame) -> None:
        if frame.header.resource == "pool" and frame.header.method == method:
            counter["count"] += 1

    client.on(on_frame)
    return counter


async def wait_for(predicate, timeout: float = 2.0) -> bool:
    """True if ``predicate()`` becomes true within the timeout (polled)."""
    deadline = asyncio.get_event_loop().time() + timeout
    while asyncio.get_event_loop().time() < deadline:
        if predicate():
            return True
        await asyncio.sleep(0.025)
    return predicate()


async def settled_false(future: asyncio.Future, timeout: float = SHORT_TIMEOUT) -> bool:
    """True when ``future`` does NOT resolve within the timeout (i.e. no event fired)."""
    try:
        await asyncio.wait_for(asyncio.shield(future), timeout)
        return False
    except asyncio.TimeoutError:
        return True
