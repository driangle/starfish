import { describe, it, expect, vi, beforeEach } from "vitest";
import { StarfishP5 } from "../starfish-p5.js";
import { createMockClient, createStarfishP5, type MockClient } from "./support.js";

describe("StarfishP5 shared data", () => {
  let mockClient: MockClient;
  let sf: StarfishP5;

  beforeEach(() => {
    mockClient = createMockClient();
    sf = createStarfishP5(mockClient);
  });

  it("setShared saves session-scoped data", async () => {
    await sf.start();
    await sf.setShared("color", "red");

    expect(mockClient.save).toHaveBeenCalledWith({
      key: "color",
      scope: "session",
      op: "replace",
      data: "red",
    });
  });

  it("getShared returns cached data", async () => {
    await sf.start();

    mockClient.changed$.emit({
      key: "score",
      scope: "session",
      data: 42,
      version: 1,
    });

    expect(sf.getShared("score")).toBe(42);
  });

  it("onShared watches key changes", async () => {
    await sf.start();
    const cb = vi.fn();
    sf.onShared("bg", cb);

    mockClient._keyStreams.get("bg")!.emit({
      key: "bg",
      scope: "session",
      data: { r: 255, g: 0, b: 0 },
      version: 1,
    });

    expect(cb).toHaveBeenCalledWith({ r: 255, g: 0, b: 0 });
  });

  it("getShared hydrates keys that existed before join", async () => {
    mockClient.get.mockResolvedValue({
      key: "bg",
      scope: "session",
      data: "blue",
      version: 3,
    });
    await sf.start();

    // First read misses the empty cache but kicks off a hydration fetch.
    expect(sf.getShared("bg")).toBeUndefined();
    expect(mockClient.get).toHaveBeenCalledWith({ key: "bg", scope: "session" });

    // A subsequent read (e.g. the next draw frame) sees the hydrated value.
    await vi.waitFor(() => expect(sf.getShared("bg")).toBe("blue"));
  });

  it("getShared only fetches a key once while a hydration is in flight", async () => {
    mockClient.get.mockResolvedValue({
      key: "bg",
      scope: "session",
      data: "blue",
      version: 3,
    });
    await sf.start();

    sf.getShared("bg");
    sf.getShared("bg");
    sf.getShared("bg");

    expect(mockClient.get).toHaveBeenCalledTimes(1);
  });

  it("onShared delivers a value that existed before join", async () => {
    mockClient.get.mockResolvedValue({
      key: "bg",
      scope: "session",
      data: { r: 1, g: 2, b: 3 },
      version: 3,
    });
    await sf.start();

    const cb = vi.fn();
    sf.onShared("bg", cb);

    await vi.waitFor(() => expect(cb).toHaveBeenCalledWith({ r: 1, g: 2, b: 3 }));
  });

  it("onShared registered before start delivers the pre-existing value after start", async () => {
    mockClient.get.mockResolvedValue({
      key: "bg",
      scope: "session",
      data: "green",
      version: 3,
    });

    const cb = vi.fn();
    sf.onShared("bg", cb); // registered while disconnected
    expect(cb).not.toHaveBeenCalled();

    await sf.start();

    await vi.waitFor(() => expect(cb).toHaveBeenCalledWith("green"));
  });
});
