import { describe, it, expect, vi, beforeEach } from "vitest";
import { StarfishP5 } from "../starfish-p5.js";
import { createMockClient, createStarfishP5, type MockClient } from "./support.js";

describe("StarfishP5 pools", () => {
  let mockClient: MockClient;
  let sf: StarfishP5;

  beforeEach(() => {
    mockClient = createMockClient();
    sf = createStarfishP5(mockClient);
  });

  describe("joinPool", () => {
    it("calls client.pool.enter with defaults and provided options", async () => {
      await sf.start();
      await sf.joinPool("lobby", {}, vi.fn());

      expect(mockClient.pool.enter).toHaveBeenCalledWith("lobby", {
        create: true,
        groupSize: 2,
        mode: "auto",
      });
    });

    it("passes custom groupSize and mode", async () => {
      await sf.start();
      await sf.joinPool(
        "lobby",
        { groupSize: 4, mode: "claim", attributes: { level: 5 } },
        vi.fn(),
      );

      expect(mockClient.pool.enter).toHaveBeenCalledWith("lobby", {
        create: true,
        groupSize: 4,
        mode: "claim",
        attributes: { level: 5 },
      });
    });

    it("invokes onMatch when the SDK fires a matched event", async () => {
      await sf.start();
      const onMatch = vi.fn();
      await sf.joinPool("lobby", {}, onMatch);

      mockClient._poolMatched$.emit({
        pool: "lobby",
        session: "session-123",
        peers: [{ id: "peer-1" }, { id: "peer-2" }],
      });

      expect(onMatch).toHaveBeenCalledWith({
        pool: "lobby",
        peers: ["peer-1", "peer-2"],
        session: "session-123",
      });
    });

    it("ignores matched events for other pools", async () => {
      await sf.start();
      const onMatch = vi.fn();
      await sf.joinPool("lobby", {}, onMatch);

      mockClient._poolMatched$.emit({
        pool: "other-pool",
        session: "session-456",
        peers: [{ id: "peer-3" }],
      });

      expect(onMatch).not.toHaveBeenCalled();
    });
  });

  describe("joinPolicy", () => {
    it("enters via a declared policy without client-supplied config", async () => {
      await sf.start();
      await sf.joinPolicy("duos", { attributes: { language: "en" } }, vi.fn());

      expect(mockClient.pool.enter).toHaveBeenCalledWith({
        policy: "duos",
        attributes: { language: "en" },
      });
    });

    it("invokes onMatch when the policy pool matches (pool name == policy name)", async () => {
      await sf.start();
      const onMatch = vi.fn();
      await sf.joinPolicy("duos", {}, onMatch);

      mockClient._poolMatched$.emit({
        pool: "duos",
        session: "session-p1",
        peers: [{ id: "peer-1" }, { id: "peer-2" }],
      });

      expect(onMatch).toHaveBeenCalledWith({
        pool: "duos",
        peers: ["peer-1", "peer-2"],
        session: "session-p1",
      });
    });

    it("stops firing onMatch after leaving the policy pool", async () => {
      await sf.start();
      const onMatch = vi.fn();
      await sf.joinPolicy("duos", {}, onMatch);

      await sf.leavePool("duos");

      mockClient._poolMatched$.emit({
        pool: "duos",
        session: "session-p2",
        peers: [{ id: "peer-1" }],
      });

      expect(onMatch).not.toHaveBeenCalled();
      expect(mockClient.pool.leave).toHaveBeenCalledWith("duos");
    });
  });

  describe("leavePool", () => {
    it("calls client.pool.leave", async () => {
      await sf.start();
      await sf.leavePool("lobby");

      expect(mockClient.pool.leave).toHaveBeenCalledWith("lobby");
    });

    it("detaches its own match subscription so onMatch stops firing", async () => {
      await sf.start();
      const onMatch = vi.fn();
      await sf.joinPool("lobby", {}, onMatch);

      await sf.leavePool("lobby");

      mockClient._poolMatched$.emit({
        pool: "lobby",
        session: "session-1",
        peers: [{ id: "peer-1" }],
      });

      expect(onMatch).not.toHaveBeenCalled();
    });

    it("leaves only the named pool, keeping other pools subscribed", async () => {
      await sf.start();
      const lobbyMatch = vi.fn();
      const arenaMatch = vi.fn();
      await sf.joinPool("lobby", {}, lobbyMatch);
      await sf.joinPool("arena", {}, arenaMatch);

      await sf.leavePool("lobby");

      mockClient._poolMatched$.emit({
        pool: "arena",
        session: "session-2",
        peers: [{ id: "peer-2" }],
      });

      expect(lobbyMatch).not.toHaveBeenCalled();
      expect(arenaMatch).toHaveBeenCalledTimes(1);
    });
  });

  describe("re-joinPool", () => {
    it("does not issue a duplicate enter or stack a second callback", async () => {
      await sf.start();
      const onMatch = vi.fn();

      await sf.joinPool("lobby", {}, onMatch);
      await sf.joinPool("lobby", {}, onMatch); // duplicate — should be a no-op

      expect(mockClient.pool.enter).toHaveBeenCalledTimes(1);

      mockClient._poolMatched$.emit({
        pool: "lobby",
        session: "session-3",
        peers: [{ id: "peer-1" }, { id: "peer-2" }],
      });

      expect(onMatch).toHaveBeenCalledTimes(1);
    });

    it("allows re-joining a pool after leaving it", async () => {
      await sf.start();
      const onMatch = vi.fn();

      await sf.joinPool("lobby", {}, onMatch);
      await sf.leavePool("lobby");
      await sf.joinPool("lobby", {}, onMatch);

      expect(mockClient.pool.enter).toHaveBeenCalledTimes(2);

      mockClient._poolMatched$.emit({
        pool: "lobby",
        session: "session-4",
        peers: [{ id: "peer-1" }],
      });

      expect(onMatch).toHaveBeenCalledTimes(1);
    });
  });

  describe("pool cleanup on stop", () => {
    it("removes pool subscriptions when stop is called", async () => {
      await sf.start();
      const onMatch = vi.fn();
      await sf.joinPool("lobby", {}, onMatch);

      await sf.stop();

      // Emit after stop — callback should not fire
      mockClient._poolMatched$.emit({
        pool: "lobby",
        session: "session-789",
        peers: [{ id: "peer-4" }],
      });

      expect(onMatch).not.toHaveBeenCalled();
    });
  });
});
