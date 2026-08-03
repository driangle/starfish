from __future__ import annotations

import asyncio
import math
import time
from typing import TYPE_CHECKING, Callable

from .id import next_id
from .types import StarfishFrame, StarfishHeader

if TYPE_CHECKING:
    from .connection import Connection

MIN_SAMPLE_COUNT = 5
RESYNC_INTERVAL_SECONDS = 30


class Clock:
    def __init__(self, connection: Connection) -> None:
        self._connection = connection
        self._offset: float = 0
        self._error = math.inf
        self._base_local_time: float | None = None
        self._drift_rate = 0.0
        self._resync_timer: asyncio.TimerHandle | None = None
        self._resync_paused = False
        self._sync_task: asyncio.Task[float] | None = None

    @property
    def offset(self) -> float:
        if self._base_local_time is None:
            return self._offset
        return self._offset + (_local_now() - self._base_local_time) * self._drift_rate

    @property
    def error(self) -> float:
        """Estimated clock uncertainty in milliseconds (approximately min RTT / 2)."""
        return self._error

    @property
    def synchronized(self) -> bool:
        return self._base_local_time is not None

    def now(self) -> float:
        return _local_now() + self.offset

    async def sync(self, samples: int = MIN_SAMPLE_COUNT) -> float:
        if self._sync_task is not None:
            return await self._sync_task

        self._clear_resync_timer()
        sample_count = max(MIN_SAMPLE_COUNT, int(samples))
        self._sync_task = asyncio.create_task(self._perform_sync(sample_count))
        task = self._sync_task
        try:
            return await task
        finally:
            if self._sync_task is task:
                self._sync_task = None
                if self.synchronized:
                    self._schedule_resync()

    async def _perform_sync(self, sample_count: int) -> float:
        clock_samples: list[tuple[float, float, float]] = []

        for _ in range(sample_count):
            t1 = _local_now()
            frame = StarfishFrame(
                header=StarfishHeader(
                    id=next_id("clock"),
                    resource="clock",
                    method="sync",
                    kind="request",
                    ts=int(t1),
                ),
            )
            response = await self._connection.send_and_wait(frame)
            t4 = _local_now()

            server_time = response.payload.get("serverTime") if response.payload else None
            if isinstance(server_time, bool) or not isinstance(server_time, (int, float)):
                continue

            server_recv = response.payload.get("serverRecvTime")
            server_send = response.payload.get("serverSendTime")
            four_timestamps = all(
                not isinstance(value, bool) and isinstance(value, (int, float))
                for value in (server_recv, server_send)
            )
            if four_timestamps:
                rtt = t4 - t1 - (server_send - server_recv)
                offset = ((server_recv - t1) + (server_send - t4)) / 2
            else:
                rtt = t4 - t1
                offset = server_time - (t1 + rtt / 2)

            if math.isfinite(rtt) and rtt >= 0 and math.isfinite(offset):
                clock_samples.append((offset, rtt, (t1 + t4) / 2))

        if not clock_samples:
            raise RuntimeError(f"Clock sync failed: no server time in {sample_count} sample(s).")

        min_rtt = min(sample[1] for sample in clock_samples)
        best_samples = [sample for sample in clock_samples if sample[1] == min_rtt]
        next_offset = _average(sample[0] for sample in best_samples)
        next_local_time = _average(sample[2] for sample in best_samples)

        if self._base_local_time is not None and next_local_time > self._base_local_time:
            self._drift_rate = (next_offset - self._offset) / (
                next_local_time - self._base_local_time
            )
        self._offset = next_offset
        self._base_local_time = next_local_time
        self._error = min_rtt / 2
        return self.offset

    def at(self, server_time: float, callback: Callable[[], None]) -> asyncio.TimerHandle:
        clock_rate = max(float.fromhex("0x1.0p-52"), 1 + self._drift_rate)
        delay = max(0, (server_time - self.now()) / clock_rate) / 1000
        loop = asyncio.get_running_loop()
        return loop.call_later(delay, callback)

    def pause(self) -> None:
        self._resync_paused = True
        self._clear_resync_timer()

    def resume(self) -> None:
        self._resync_paused = False
        if self.synchronized:
            self._schedule_resync()

    def _schedule_resync(self) -> None:
        if self._resync_paused or self._resync_timer is not None:
            return

        loop = asyncio.get_running_loop()

        def resync() -> None:
            self._resync_timer = None
            task = asyncio.create_task(self.sync())
            task.add_done_callback(_consume_task_error)

        self._resync_timer = loop.call_later(RESYNC_INTERVAL_SECONDS, resync)

    def _clear_resync_timer(self) -> None:
        if self._resync_timer is not None:
            self._resync_timer.cancel()
            self._resync_timer = None


def _local_now() -> float:
    return time.time() * 1000


def _average(values) -> float:
    values = list(values)
    return sum(values) / len(values)


def _consume_task_error(task: asyncio.Task[float]) -> None:
    if not task.cancelled():
        task.exception()
