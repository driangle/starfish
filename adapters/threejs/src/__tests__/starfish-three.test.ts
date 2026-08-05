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
      expect(mockClient.topics.subscribe).toHaveBeenCalledWith("events");
    });

    it("joins via a policy when session is omitted and a project is set", async () => {
      const policySf = new StarfishThree({
        url: "ws://test",
        project: "studio-42",
        policy: "duos",
        attributes: { language: "en" },
      });
      (policySf as any).client = mockClient;

      await policySf.start();

      expect(mockClient.joinProject).toHaveBeenCalledWith("studio-42", {
        policy: "duos",
        meta: { language: "en" },
      });
      expect(mockClient.join).not.toHaveBeenCalled();
    });

    it("uses the Project's default policy when neither policy nor session is set", async () => {
      const defaultSf = new StarfishThree({ url: "ws://test", project: "studio-42" });
      (defaultSf as any).client = mockClient;

      await defaultSf.start();

      expect(mockClient.joinProject).toHaveBeenCalledWith("studio-42", {
        policy: undefined,
        meta: undefined,
      });
    });

    it("throws when neither a session nor a project is configured", async () => {
      const badSf = new StarfishThree({ url: "ws://test" });
      (badSf as any).client = mockClient;

      await expect(badSf.start()).rejects.toThrow(/session.*or.*project/i);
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

      await vi.waitFor(() => expect(mockClient.topics.subscribe).toHaveBeenCalledWith("moves"));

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
      expect(mockClient.topics.publish).toHaveBeenCalledWith("moves", { dx: 1 });
    });
  });

  describe("stream", () => {
    it("publishes with unreliable RTC delivery options", async () => {
      await sf.start();
      sf.stream("pose", { head: [0, 1, 0] });

      expect(mockClient.topics.publish).toHaveBeenCalledWith(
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
      expect(mockClient.messaging.send).toHaveBeenCalledWith("peer-1", { msg: "hi" });
    });

    it("broadcast delegates to client.broadcast", async () => {
      await sf.start();
      sf.broadcast({ msg: "hello" });
      expect(mockClient.messaging.broadcast).toHaveBeenCalledWith({ msg: "hello" });
    });
  });

  describe("clientId", () => {
    it("returns client id from underlying client", () => {
      expect(sf.clientId).toBe("test-client-id");
    });
  });

  describe("on unsubscribe / de-dupe", () => {
    const frame = (topic: string, payload: unknown) => ({
      header: {
        id: "msg",
        resource: "topic",
        method: "message",
        kind: "event",
        topic,
        from: "peer-1",
      },
      payload,
    });

    it("returns an unsubscribe that detaches just that callback", async () => {
      await sf.start();
      const cb = vi.fn();
      const off = sf.on("moves", cb);
      await vi.waitFor(() => expect(mockClient.topics.subscribe).toHaveBeenCalledWith("moves"));

      off();
      mockClient._topicStreams.get("moves")!.emit(frame("moves", { dx: 1 }) as never);

      expect(cb).not.toHaveBeenCalled();
    });

    it("subscribes a topic once at the SDK level no matter how many callbacks", async () => {
      await sf.start();
      const a = vi.fn();
      const b = vi.fn();
      sf.on("moves", a);
      sf.on("moves", b);
      await vi.waitFor(() => expect(mockClient.topics.subscribe).toHaveBeenCalledWith("moves"));

      const movesCalls = mockClient.topics.subscribe.mock.calls.filter((c) => c[0] === "moves");
      expect(movesCalls).toHaveLength(1);

      mockClient._topicStreams.get("moves")!.emit(frame("moves", { dx: 2 }) as never);
      expect(a).toHaveBeenCalledWith({ dx: 2 }, "peer-1");
      expect(b).toHaveBeenCalledWith({ dx: 2 }, "peer-1");
    });
  });

  describe("peers snapshot", () => {
    it("returns a copy, not the live internal array", async () => {
      await sf.start();
      mockClient.presence$.set(new Map([["peer-1", { name: "A" }]]));

      const snapshot = sf.peers;
      snapshot.push({ id: "hacker", presence: {} } as never);

      expect(sf.peers).toHaveLength(1);
      expect(sf.peers[0].id).toBe("peer-1");
    });
  });

  describe("start idempotency", () => {
    it("a second start() does not reconnect or re-join", async () => {
      await sf.start();
      await sf.start();

      expect(mockClient.connect).toHaveBeenCalledTimes(1);
      expect(mockClient.join).toHaveBeenCalledTimes(1);
    });
  });

  describe("media getter", () => {
    it("is null and hasMedia is false when media is disabled", () => {
      expect(sf.media).toBeNull();
      expect(sf.hasMedia).toBe(false);
    });
  });
});
