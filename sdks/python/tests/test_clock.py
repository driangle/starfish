import asyncio
import itertools
import math
import time
from unittest.mock import AsyncMock, MagicMock

import pytest

from starfish.clock import Clock
from starfish.types import StarfishFrame, StarfishHeader


def mock_connection():
    conn = MagicMock()
    conn.send_and_wait = AsyncMock()
    return conn


class TestClock:
    def test_starts_with_zero_offset(self):
        conn = mock_connection()
        clock = Clock(conn)
        assert clock.offset == 0
        assert math.isinf(clock.error)
        assert clock.synchronized is False

    def test_now_returns_current_time_plus_offset(self):
        conn = mock_connection()
        clock = Clock(conn)
        before = time.time() * 1000
        result = clock.now()
        after = time.time() * 1000
        assert before <= result <= after

    async def test_sync_estimates_offset_from_multiple_samples(self):
        conn = mock_connection()
        clock = Clock(conn)

        call_count = 0

        async def mock_send_and_wait(frame):
            nonlocal call_count
            call_count += 1
            # Simulate server time being 100ms ahead with ~0ms RTT
            client_time = time.time() * 1000
            return StarfishFrame(
                header=StarfishHeader(
                    id=f"clock_{call_count}",
                    resource="clock",
                    method="sync",
                    kind="response",
                    reply_to=f"clock_{call_count}",
                ),
                payload={"serverTime": client_time + 100},
            )

        conn.send_and_wait = mock_send_and_wait

        offset = await clock.sync(3)

        assert call_count == 5
        assert abs(offset - 100) < 10  # ~100ms offset, allowing for test execution time
        assert clock.offset == offset
        assert clock.synchronized is True

    async def test_sync_uses_minimum_rtt_and_exposes_uncertainty(self, monkeypatch):
        conn = mock_connection()
        clock = Clock(conn)
        samples = [
            (80, 900),
            (10, 100),
            (40, 600),
            (60, -300),
            (20, 250),
        ]
        local_times = []
        responses = []
        for index, (rtt, offset) in enumerate(samples):
            t1 = 1000 + index * 100
            local_times.extend((t1, t1 + rtt))
            responses.append(t1 + rtt / 2 + offset)
        times = itertools.chain(local_times, itertools.repeat(local_times[-1]))
        monkeypatch.setattr("starfish.clock._local_now", lambda: next(times))

        call = 0

        async def send_and_wait(_frame):
            nonlocal call
            server_time = responses[call]
            call += 1
            return StarfishFrame(
                header=StarfishHeader(
                    id=f"clock_{call}", resource="clock", method="sync", kind="response"
                ),
                payload={"serverTime": server_time},
            )

        conn.send_and_wait = send_and_wait

        assert await clock.sync() == 100
        assert clock.offset == 100
        assert clock.error == 5

    def test_now_extrapolates_offset_drift(self, monkeypatch):
        clock = Clock(mock_connection())
        clock._offset = 100
        clock._base_local_time = 1000
        clock._drift_rate = 0.0002
        monkeypatch.setattr("starfish.clock._local_now", lambda: 6000)

        assert clock.offset == 101
        assert clock.now() == 6101

    async def test_periodically_resyncs_and_pause_stops_timer(self, monkeypatch):
        conn = mock_connection()
        calls = 0

        async def send_and_wait(_frame):
            nonlocal calls
            calls += 1
            return StarfishFrame(
                header=StarfishHeader(
                    id=f"clock_{calls}", resource="clock", method="sync", kind="response"
                ),
                payload={"serverTime": time.time() * 1000},
            )

        conn.send_and_wait = send_and_wait
        monkeypatch.setattr("starfish.clock.RESYNC_INTERVAL_SECONDS", 0.01)
        clock = Clock(conn)

        await clock.sync()
        assert calls == 5
        await asyncio.sleep(0.025)
        assert calls >= 10

        clock.pause()
        calls_after_pause = calls
        await asyncio.sleep(0.02)
        assert calls == calls_after_pause

    async def test_sync_fails_without_a_valid_server_time(self):
        conn = mock_connection()
        conn.send_and_wait.return_value = StarfishFrame(
            header=StarfishHeader(id="clock_1", resource="clock", method="sync", kind="response"),
            payload={},
        )

        with pytest.raises(RuntimeError, match="Clock sync failed"):
            await Clock(conn).sync()

    async def test_at_schedules_callback_at_server_time(self):
        conn = mock_connection()
        clock = Clock(conn)
        clock._offset = 100  # server is 100ms ahead

        callback_called = asyncio.Event()

        def callback():
            callback_called.set()

        server_time = time.time() * 1000 + 100 + 50  # 50ms from now in server time
        clock.at(server_time, callback)

        # Should fire within ~100ms
        await asyncio.wait_for(callback_called.wait(), timeout=1.0)
        assert callback_called.is_set()
