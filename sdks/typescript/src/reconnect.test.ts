import { describe, it, expect } from "vitest";
import { computeReconnectDelay } from "./reconnect.js";

describe("computeReconnectDelay", () => {
  it("returns null when reconnect is disabled", () => {
    expect(computeReconnectDelay(0, { enabled: false })).toBeNull();
  });

  it("returns null once max retries are exhausted", () => {
    expect(computeReconnectDelay(3, { maxRetries: 3 })).toBeNull();
  });

  it("grows the delay with each attempt, capped at maxDelayMs", () => {
    const d0 = computeReconnectDelay(0, { baseDelayMs: 1000, maxDelayMs: 30_000 })!;
    const d3 = computeReconnectDelay(3, { baseDelayMs: 1000, maxDelayMs: 30_000 })!;
    expect(d0).toBeGreaterThanOrEqual(1000);
    expect(d3).toBeGreaterThan(d0);
    expect(computeReconnectDelay(20, { baseDelayMs: 1000, maxDelayMs: 30_000 })).toBe(30_000);
  });

  it("never returns a negative delay even with a misconfigured negative baseDelayMs", () => {
    const delay = computeReconnectDelay(0, { baseDelayMs: -5000, maxDelayMs: -1000 });
    expect(delay).not.toBeNull();
    expect(delay!).toBeGreaterThanOrEqual(0);
  });
});
