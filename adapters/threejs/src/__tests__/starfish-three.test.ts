import { describe, it, expect, vi, beforeEach } from "vitest";
import { StarfishThree } from "../starfish-three.js";
import { createMockClient, createStarfishThree, type MockClient } from "./support.js";

describe("StarfishThree", () => {
  let mockClient: MockClient;
  let sf: StarfishThree;

  beforeEach(() => {
    mockClient = createMockClient();
    sf = createStarfishThree(mockClient);
  });

  describe("start", () => {
    it("connects and joins session", async () => {
      await sf.start();
      expect(mockClient.connect).toHaveBeenCalled();
      expect(mockClient.join).toHaveBeenCalledWith("test-session");
    });

    it("sets connected to true after start", async () => {
      expect(sf.connected).toBe(false);
      await sf.start();
      expect(sf.connected).toBe(true);
    });

    it("processes pending topic subscriptions", async () => {
      const cb = vi.fn();
      sf.on("events", cb);
      await sf.start();
      expect(mockClient.subscribe).toHaveBeenCalledWith("events");
    });
  });

  describe("stop", () => {
    it("disconnects the client", async () => {
      await sf.start();
      await sf.stop();
      expect(mockClient.disconnect).toHaveBeenCalled();
    });
  });

  describe("peers", () => {
    it("returns peers from presence map", async () => {
      await sf.start();
      mockClient.presence$.set(
        new Map([
          ["test-client-id", { pos: [0, 0, 0] }],
          ["peer-1", { pos: [1, 2, 3], name: "Alice" }],
        ]),
      );

      expect(sf.peers).toHaveLength(1);
      expect(sf.peers[0].id).toBe("peer-1");
      expect(sf.peers[0].presence).toEqual({ pos: [1, 2, 3], name: "Alice" });
    });
  });

  describe("setPresence", () => {
    it("broadcasts presence data", async () => {
      await sf.start();
      sf.setPresence({ pos: [1, 2, 3] });
      expect(mockClient.presence.set).toHaveBeenCalledWith({ pos: [1, 2, 3] });
    });

    it("throttles rapid calls", async () => {
      const throttled = new StarfishThree({
        url: "ws://test",
        session: "s",
        presence: { throttleMs: 1000 },
      });
      (throttled as any).client = mockClient;
      (throttled as any)._connected = true;

      await throttled.start();
      throttled.setPresence({ pos: [1, 0, 0] });
      throttled.setPresence({ pos: [2, 0, 0] });
      throttled.setPresence({ pos: [3, 0, 0] });

      expect(mockClient.presence.set).toHaveBeenCalledTimes(1);
      expect(mockClient.presence.set).toHaveBeenCalledWith({ pos: [1, 0, 0] });
    });

    it("flushes the final dropped value when the window elapses (trailing edge)", async () => {
      vi.useFakeTimers();
      try {
        const throttled = new StarfishThree({
          url: "ws://test",
          session: "s",
          presence: { throttleMs: 1000 },
        });
        (throttled as any).client = mockClient;
        (throttled as any)._connected = true;

        throttled.setPresence({ pos: [1, 0, 0] }); // leading edge — sent
        throttled.setPresence({ pos: [2, 0, 0] }); // dropped, becomes pending
        throttled.setPresence({ pos: [3, 0, 0] }); // dropped, replaces pending

        expect(mockClient.presence.set).toHaveBeenCalledTimes(1);
        expect(mockClient.presence.set).toHaveBeenCalledWith({ pos: [1, 0, 0] });

        vi.advanceTimersByTime(1000);

        expect(mockClient.presence.set).toHaveBeenCalledTimes(2);
        expect(mockClient.presence.set).toHaveBeenLastCalledWith({ pos: [3, 0, 0] });
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("on/emit", () => {
    it("subscribes to topics and receives messages", async () => {
      const cb = vi.fn();
      await sf.start();
      sf.on("moves", cb);

      await vi.waitFor(() => expect(mockClient.subscribe).toHaveBeenCalledWith("moves"));

      mockClient._topicStreams.get("moves")!.emit({
        header: {
          id: "msg_1",
          resource: "topic",
          method: "message",
          kind: "event",
          topic: "moves",
          from: "peer-1",
        },
        payload: { dx: 1, dy: 0 },
      });

      expect(cb).toHaveBeenCalledWith({ dx: 1, dy: 0 }, "peer-1");
    });

    it("publishes to topics", async () => {
      await sf.start();
      sf.emit("moves", { dx: 1 });
      expect(mockClient.publish).toHaveBeenCalledWith("moves", { dx: 1 });
    });
  });

  describe("stream", () => {
    it("publishes with unreliable RTC delivery options", async () => {
      await sf.start();
      sf.stream("pose", { head: [0, 1, 0] });

      expect(mockClient.publish).toHaveBeenCalledWith(
        "pose",
        { head: [0, 1, 0] },
        {
          delivery: {
            reliability: "unreliable",
            ordering: "unordered",
            preferTransport: "rtc",
          },
        },
      );
    });
  });

  describe("messaging", () => {
    it("sendTo delegates to client.send", async () => {
      await sf.start();
      sf.sendTo("peer-1", { msg: "hi" });
      expect(mockClient.send).toHaveBeenCalledWith("peer-1", { msg: "hi" });
    });

    it("broadcast delegates to client.broadcast", async () => {
      await sf.start();
      sf.broadcast({ msg: "hello" });
      expect(mockClient.broadcast).toHaveBeenCalledWith({ msg: "hello" });
    });
  });

  describe("clientId", () => {
    it("returns client id from underlying client", () => {
      expect(sf.clientId).toBe("test-client-id");
    });
  });
});
