from __future__ import annotations

import asyncio
from typing import Callable

from .clock import Clock
from .types import StarfishFrame

MAX_SCHEDULE_HORIZON_MS = 5 * 60_000


class ScheduledDelivery:
    """Hold synchronized cue events until their server-clock surface time (§22.3)."""

    def __init__(self, clock: Clock, dispatch: Callable[[StarfishFrame], None]) -> None:
        self._clock = clock
        self._dispatch = dispatch
        self._timers: set[asyncio.TimerHandle] = set()

    def handle(self, frame: StarfishFrame) -> None:
        header = frame.header
        schedulable = (header.resource, header.method) in {
            ("topic", "message"),
            ("message", "message"),
            ("session", "broadcast"),
        }
        exec_at = header.exec_at

        if (
            not schedulable
            or exec_at is None
            or not self._clock.synchronized
            or exec_at <= self._clock.now()
        ):
            self._dispatch(frame)
            return

        target_time = min(exec_at, self._clock.now() + MAX_SCHEDULE_HORIZON_MS)
        timer: asyncio.TimerHandle

        def surface() -> None:
            self._timers.discard(timer)
            self._dispatch(frame)

        timer = self._clock.at(target_time, surface)
        self._timers.add(timer)

    def clear(self) -> None:
        for timer in self._timers:
            timer.cancel()
        self._timers.clear()
