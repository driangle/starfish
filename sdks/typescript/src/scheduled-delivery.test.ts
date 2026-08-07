import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clock } from "./clock.js";
import { ScheduledDelivery } from "./scheduled-delivery.js";
import type { StarfishFrame } from "./types.js";

function scheduledFrame(execAt: number): StarfishFrame {
  return {
    header: {
      id: "cue_1",
      resource: "message",
      method: "message",
      kind: "event",
      execAt,
    },
  };
}

describe("ScheduledDelivery", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("caps how long a far-future frame is held", () => {
    const clock = mockClock();
    const dispatch = vi.fn();
    const scheduler = new ScheduledDelivery(clock, dispatch);

    scheduler.handle(scheduledFrame(3_601_000));
    vi.advanceTimersByTime(299_999);
    expect(dispatch).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it("cancels held frames when cleared", () => {
    const clock = mockClock();
    const dispatch = vi.fn();
    const scheduler = new ScheduledDelivery(clock, dispatch);

    scheduler.handle(scheduledFrame(2_000));
    scheduler.clear();
    vi.advanceTimersByTime(1_000);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

function mockClock(): Clock {
  return {
    synchronized: true,
    now: () => Date.now(),
    runAt: (serverTime, callback) => {
      const timer = setTimeout(callback, serverTime - Date.now());
      return () => clearTimeout(timer);
    },
  } as Clock;
}
