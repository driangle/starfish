import asyncio
from unittest.mock import MagicMock

import pytest

from starfish.scheduled_delivery import MAX_SCHEDULE_HORIZON_MS, ScheduledDelivery
from starfish.types import StarfishFrame, StarfishHeader


def cue(resource: str = "message", method: str = "message", exec_at: float = 100) -> StarfishFrame:
    return StarfishFrame(
        header=StarfishHeader(
            id="cue_1", resource=resource, method=method, kind="event", exec_at=exec_at
        )
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("resource", "method"),
    [("topic", "message"), ("message", "message"), ("session", "broadcast")],
)
async def test_holds_cue_until_exec_at(resource, method):
    loop = asyncio.get_running_loop()
    clock = MagicMock()
    clock.synchronized = True
    clock.now.return_value = 1000
    clock.at.side_effect = lambda _when, callback: loop.call_later(0.02, callback)
    received = []
    scheduler = ScheduledDelivery(clock, received.append)

    frame = cue(resource, method, 1500)
    scheduler.handle(frame)
    assert received == []
    await asyncio.sleep(0.03)
    assert received == [frame]


@pytest.mark.parametrize("synchronized,exec_at", [(False, 1500), (True, 999)])
def test_surfaces_immediately_when_unsynced_or_past(synchronized, exec_at):
    clock = MagicMock()
    clock.synchronized = synchronized
    clock.now.return_value = 1000
    received = []

    frame = cue(exec_at=exec_at)
    ScheduledDelivery(clock, received.append).handle(frame)

    assert received == [frame]
    clock.at.assert_not_called()


def test_caps_far_future_hold_and_clear_cancels_timer():
    clock = MagicMock()
    clock.synchronized = True
    clock.now.return_value = 1000
    timer = MagicMock()
    clock.at.return_value = timer
    scheduler = ScheduledDelivery(clock, MagicMock())

    scheduler.handle(cue(exec_at=3_601_000))
    assert clock.at.call_args[0][0] == 1000 + MAX_SCHEDULE_HORIZON_MS

    scheduler.clear()
    timer.cancel.assert_called_once()
