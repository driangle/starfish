import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Clock } from "./clock.js";
import type { Connection } from "./connection.js";

function mockConnection(): Connection {
  return {
    sendAndWait: vi.fn(),
  } as unknown as Connection;
}

describe("Clock", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts with zero offset", () => {
    const conn = mockConnection();
    const clock = new Clock(conn);
    expect(clock.offset).toBe(0);
    expect(clock.error).toBe(Number.POSITIVE_INFINITY);
    expect(clock.synchronized).toBe(false);
  });

  it("now() returns Date.now() + offset", () => {
    const conn = mockConnection();
    const clock = new Clock(conn);

    vi.setSystemTime(1000);
    expect(clock.now()).toBe(1000);
  });

  it("sync() estimates offset from at least five samples", async () => {
    const conn = mockConnection();
    const clock = new Clock(conn);

    let callCount = 0;
    vi.mocked(conn.sendAndWait).mockImplementation(async () => {
      callCount++;
      // Simulate server time being 100ms ahead with 10ms RTT
      const clientTime = Date.now();
      return {
        header: {
          id: `clock_${callCount}`,
          resource: "clock",
          method: "sync",
          kind: "response" as const,
          replyTo: `clock_${callCount}`,
        },
        payload: { serverTime: clientTime + 100 },
      };
    });

    vi.setSystemTime(1000);
    const offset = await clock.sync(3);

    expect(conn.sendAndWait).toHaveBeenCalledTimes(5);
    // With 0ms RTT in mock, offset should be ~100
    expect(offset).toBe(100);
    expect(clock.offset).toBe(100);
    expect(clock.error).toBe(0);
    expect(clock.synchronized).toBe(true);
  });

  it("uses the minimum-RTT sample and exposes half its RTT as error", async () => {
    const conn = mockConnection();
    const clock = new Clock(conn);
    const samples = [
      { rtt: 80, offset: 900 },
      { rtt: 10, offset: 100 },
      { rtt: 40, offset: 600 },
      { rtt: 60, offset: -300 },
      { rtt: 20, offset: 250 },
    ];
    let index = 0;

    vi.mocked(conn.sendAndWait).mockImplementation(async () => {
      const sample = samples[index++];
      const sentAt = Date.now();
      vi.advanceTimersByTime(sample.rtt);
      return {
        header: {
          id: `clock_${index}`,
          resource: "clock",
          method: "sync",
          kind: "response" as const,
        },
        payload: { serverTime: sentAt + sample.rtt / 2 + sample.offset },
      };
    });

    vi.setSystemTime(1_000);
    expect(await clock.sync()).toBe(100);
    expect(clock.offset).toBe(100);
    expect(clock.error).toBe(5);
  });

  it("extrapolates offset drift between sync rounds", async () => {
    const conn = mockConnection();
    const clock = new Clock(conn);
    let serverOffset = 100;
    vi.mocked(conn.sendAndWait).mockImplementation(async () => ({
      header: {
        id: "clock",
        resource: "clock",
        method: "sync",
        kind: "response" as const,
      },
      payload: { serverTime: Date.now() + serverOffset },
    }));

    vi.setSystemTime(1_000);
    await clock.sync();
    vi.setSystemTime(11_000);
    serverOffset = 102;
    await clock.sync();

    vi.advanceTimersByTime(5_000);
    expect(clock.offset).toBeCloseTo(103, 6);
    expect(clock.now()).toBeCloseTo(16_103, 6);
  });

  it("re-syncs every 30 seconds", async () => {
    const conn = mockConnection();
    const clock = new Clock(conn);
    vi.mocked(conn.sendAndWait).mockImplementation(async () => ({
      header: {
        id: "clock",
        resource: "clock",
        method: "sync",
        kind: "response" as const,
      },
      payload: { serverTime: Date.now() },
    }));

    await clock.sync();
    expect(conn.sendAndWait).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(conn.sendAndWait).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(1);
    expect(conn.sendAndWait).toHaveBeenCalledTimes(10);
  });

  it("sync() throws when no sample yields a server time (M15)", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: { id: "clock_1", resource: "clock", method: "sync", kind: "response" as const },
      payload: {},
    });

    const clock = new Clock(conn);
    await expect(clock.sync(3)).rejects.toThrow("Clock sync failed");
  });

  it("sync() honors a legitimate serverTime of 0 (M15)", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: { id: "clock_1", resource: "clock", method: "sync", kind: "response" as const },
      payload: { serverTime: 0 },
    });

    const clock = new Clock(conn);
    vi.setSystemTime(1000);
    // serverTime 0 with ~0ms RTT → offset -1000, and it must NOT be discarded as
    // a missing sample (the old `if (serverTime)` dropped a real 0).
    const offset = await clock.sync(1);
    expect(offset).toBe(-1000);
    expect(clock.offset).toBe(-1000);
  });

  it("runAt() schedules callback at server time", () => {
    const conn = mockConnection();
    const clock = new Clock(conn);
    // Simulate offset of +100ms (server is 100ms ahead)
    (clock as any)._offset = 100;

    vi.setSystemTime(1000);

    const callback = vi.fn();
    clock.runAt(1200, callback); // server time 1200 = local time 1100

    vi.advanceTimersByTime(99);
    expect(callback).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("runAt() returns a cancel that prevents the callback from firing", () => {
    const conn = mockConnection();
    const clock = new Clock(conn);
    (clock as any)._offset = 100;

    vi.setSystemTime(1000);

    const callback = vi.fn();
    const cancel = clock.runAt(1200, callback);

    cancel();
    vi.advanceTimersByTime(1000);
    expect(callback).not.toHaveBeenCalled();
  });
});
