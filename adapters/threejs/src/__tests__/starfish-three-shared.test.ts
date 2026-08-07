import { describe, it, expect, vi, beforeEach } from "vitest";
import { StarfishThree } from "../starfish-three.js";
import { createMockClient, createStarfishThree, type MockClient } from "./support.js";

describe("StarfishThree shared data", () => {
  let mockClient: MockClient;
  let sf: StarfishThree;

  beforeEach(() => {
    mockClient = createMockClient();
    sf = createStarfishThree(mockClient);
  });

  it("setShared saves session-scoped state", async () => {
    await sf.start();
    await sf.setShared("scene", { objects: [] });

    expect(mockClient.state.set).toHaveBeenCalledWith({
      key: "scene",
      scope: "session",
      op: "replace",
      value: { objects: [] },
    });
  });

  it("getShared returns cached value", async () => {
    await sf.start();

    mockClient.state.changes$.emit({ key: "bg", scope: "session", value: "#fff", version: 1 });

    expect(sf.getShared("bg")).toBe("#fff");
  });

  it("onShared watches key changes", async () => {
    await sf.start();
    const cb = vi.fn();
    sf.onShared("bg", cb);

    mockClient._keyStreams.get("bg")!.emit({
      key: "bg",
      scope: "session",
      value: "blue",
      version: 1,
    });

    expect(cb).toHaveBeenCalledWith("blue");
  });

  it("onShared returns an unsubscribe that detaches the watcher", async () => {
    await sf.start();
    const cb = vi.fn();
    const off = sf.onShared("bg", cb);

    off();
    mockClient._keyStreams.get("bg")!.emit({
      key: "bg",
      scope: "session",
      value: "blue",
      version: 1,
    });

    expect(cb).not.toHaveBeenCalled();
  });

  it("getShared hydrates keys that existed before join", async () => {
    mockClient.state.get.mockResolvedValue({
      key: "bg",
      scope: "session",
      value: "blue",
      version: 3,
    });
    await sf.start();

    // First read misses the empty cache but kicks off a hydration fetch.
    expect(sf.getShared("bg")).toBeUndefined();
    expect(mockClient.state.get).toHaveBeenCalledWith({ key: "bg", scope: "session" });

    // A subsequent read (e.g. the next render frame) sees the hydrated value.
    await vi.waitFor(() => expect(sf.getShared("bg")).toBe("blue"));
  });

  it("getShared only fetches a key once while a hydration is in flight", async () => {
    mockClient.state.get.mockResolvedValue({
      key: "bg",
      scope: "session",
      value: "blue",
      version: 3,
    });
    await sf.start();

    sf.getShared("bg");
    sf.getShared("bg");
    sf.getShared("bg");

    expect(mockClient.state.get).toHaveBeenCalledTimes(1);
  });

  it("onShared delivers a value that existed before join", async () => {
    mockClient.state.get.mockResolvedValue({
      key: "bg",
      scope: "session",
      value: { r: 1, g: 2, b: 3 },
      version: 3,
    });
    await sf.start();

    const cb = vi.fn();
    sf.onShared("bg", cb);

    await vi.waitFor(() => expect(cb).toHaveBeenCalledWith({ r: 1, g: 2, b: 3 }));
  });

  it("onShared registered before start delivers the pre-existing value after start", async () => {
    mockClient.state.get.mockResolvedValue({
      key: "bg",
      scope: "session",
      value: "green",
      version: 3,
    });

    const cb = vi.fn();
    sf.onShared("bg", cb); // registered while disconnected
    expect(cb).not.toHaveBeenCalled();

    await sf.start();

    await vi.waitFor(() => expect(cb).toHaveBeenCalledWith("green"));
  });
});
