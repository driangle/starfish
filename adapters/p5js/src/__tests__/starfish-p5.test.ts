import { describe, it, expect, vi, beforeEach } from "vitest";
import { StarfishP5 } from "../starfish-p5.js";
import { createMockClient, createStarfishP5, type MockClient } from "./support.js";

describe("StarfishP5", () => {
  let mockClient: MockClient;
  let sf: StarfishP5;

  beforeEach(() => {
    mockClient = createMockClient();
    sf = createStarfishP5(mockClient);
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
      sf.on("chat", cb);

      await sf.start();

      expect(mockClient.topics.subscribe).toHaveBeenCalledWith("chat");
    });

    it("joins via a policy when session is omitted and a project is set", async () => {
      const policySf = new StarfishP5({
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
      const defaultSf = new StarfishP5({ url: "ws://test", project: "studio-42" });
      (defaultSf as any).client = mockClient;

      await defaultSf.start();

      expect(mockClient.joinProject).toHaveBeenCalledWith("studio-42", {
        policy: undefined,
        meta: undefined,
      });
    });

    it("throws when neither a session nor a project is configured", async () => {
      const badSf = new StarfishP5({ url: "ws://test" });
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
          ["test-client-id", { status: "idle" }],
          ["peer-1", { x: 100, y: 200, name: "Alice" }],
        ]),
      );

      expect(sf.peers).toHaveLength(1);
      expect(sf.peers[0].id).toBe("peer-1");
      expect(sf.peers[0].name).toBe("Alice");
      expect(sf.peers[0].presence).toEqual({ x: 100, y: 200, name: "Alice" });
    });

    it("returns a copy — mutating it does not affect adapter state", async () => {
      await sf.start();
      mockClient.presence$.set(new Map([["peer-1", { name: "Alice" }]]));

      const snapshot = sf.peers;
      snapshot.push({ id: "ghost", presence: {} });

      expect(sf.peers).toHaveLength(1);
    });
  });

  describe("media", () => {
    it("returns null (does not throw) when media is disabled", () => {
      expect(() => sf.media).not.toThrow();
      expect(sf.media).toBeNull();
      expect(sf.hasMedia).toBe(false);
    });

    it("exposes the media plane when media is enabled", () => {
      const withMedia = new StarfishP5({
        url: "ws://test",
        session: "s",
        media: { factory: (() => ({})) as never },
      });

      expect(withMedia.hasMedia).toBe(true);
      expect(withMedia.media).not.toBeNull();
    });
  });

  describe("eachPeer", () => {
    it("iterates over all peers", async () => {
      await sf.start();

      mockClient.presence$.set(
        new Map([
          ["peer-1", { status: "active" }],
          ["peer-2", { status: "idle" }],
        ]),
      );

      const ids: string[] = [];
      sf.eachPeer((peer) => ids.push(peer.id));

      expect(ids).toEqual(["peer-1", "peer-2"]);
    });
  });

  describe("setPresence", () => {
    it("broadcasts exactly what the user passes", async () => {
      await sf.start();
      sf.setPresence({ x: 10, y: 20, color: "red" });

      expect(mockClient.presence.set).toHaveBeenCalledWith({ x: 10, y: 20, color: "red" });
    });

    it("throttles updates", async () => {
      const throttled = new StarfishP5({
        url: "ws://test",
        session: "s",
        presence: { throttleMs: 1000 },
      });
      (throttled as any).client = mockClient;
      (throttled as any)._connected = true;

      await throttled.start();
      throttled.setPresence({ a: 1 });
      throttled.setPresence({ a: 2 });
      throttled.setPresence({ a: 3 });

      expect(mockClient.presence.set).toHaveBeenCalledTimes(1);
      expect(mockClient.presence.set).toHaveBeenCalledWith({ a: 1 });
    });

    it("flushes the final dropped value when the window elapses (trailing edge)", async () => {
      vi.useFakeTimers();
      try {
        const throttled = new StarfishP5({
          url: "ws://test",
          session: "s",
          presence: { throttleMs: 1000 },
        });
        (throttled as any).client = mockClient;
        (throttled as any)._connected = true;

        throttled.setPresence({ x: 1 }); // leading edge — sent
        throttled.setPresence({ x: 2 }); // dropped, becomes pending
        throttled.setPresence({ x: 3 }); // dropped, replaces pending

        expect(mockClient.presence.set).toHaveBeenCalledTimes(1);
        expect(mockClient.presence.set).toHaveBeenCalledWith({ x: 1 });

        vi.advanceTimersByTime(1000);

        expect(mockClient.presence.set).toHaveBeenCalledTimes(2);
        expect(mockClient.presence.set).toHaveBeenLastCalledWith({ x: 3 });
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("on/emit", () => {
    it("subscribes to topics and receives messages", async () => {
      const cb = vi.fn();
      await sf.start();
      sf.on("draw", cb);

      // Wait for async subscribe
      await vi.waitFor(() => expect(mockClient.topics.subscribe).toHaveBeenCalledWith("draw"));

      // Simulate incoming message
      mockClient._topicStreams.get("draw")!.emit({
        header: {
          id: "msg_1",
          resource: "topic",
          method: "message",
          kind: "event",
          topic: "draw",
          from: "peer-1",
        },
        payload: { x: 10, y: 20 },
      });

      expect(cb).toHaveBeenCalledWith({ x: 10, y: 20 }, "peer-1");
    });

    it("publishes to topics", async () => {
      await sf.start();
      sf.emit("draw", { x: 1, y: 2 });

      expect(mockClient.topics.publish).toHaveBeenCalledWith("draw", { x: 1, y: 2 });
    });

    it("returns an unsubscribe that detaches just that callback", async () => {
      await sf.start();
      const cb = vi.fn();
      const off = sf.on("draw", cb);
      await vi.waitFor(() => expect(mockClient.topics.subscribe).toHaveBeenCalledWith("draw"));

      off();
      mockClient._topicStreams.get("draw")!.emit({
        header: { id: "m", resource: "topic", method: "message", kind: "event", topic: "draw" },
        payload: { x: 1 },
      });

      expect(cb).not.toHaveBeenCalled();
    });

    it("subscribes a topic once no matter how many callbacks register", async () => {
      await sf.start();
      const a = vi.fn();
      const b = vi.fn();
      sf.on("draw", a);
      sf.on("draw", b);
      await vi.waitFor(() => expect(mockClient.topics.subscribe).toHaveBeenCalledWith("draw"));

      const drawSubscribes = mockClient.topics.subscribe.mock.calls.filter((c) => c[0] === "draw");
      expect(drawSubscribes).toHaveLength(1);

      mockClient._topicStreams.get("draw")!.emit({
        header: {
          id: "m",
          resource: "topic",
          method: "message",
          kind: "event",
          topic: "draw",
          from: "peer-1",
        },
        payload: { n: 1 },
      });

      expect(a).toHaveBeenCalledWith({ n: 1 }, "peer-1");
      expect(b).toHaveBeenCalledWith({ n: 1 }, "peer-1");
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
      sf.broadcast({ msg: "hello all" });

      expect(mockClient.messaging.broadcast).toHaveBeenCalledWith({ msg: "hello all" });
    });
  });

  describe("clientId", () => {
    it("returns client id from underlying client", () => {
      expect(sf.clientId).toBe("test-client-id");
    });
  });
});
