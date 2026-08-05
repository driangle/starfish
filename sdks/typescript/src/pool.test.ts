import { describe, it, expect, vi, beforeEach } from "vitest";
import { Pool } from "./pool.js";
import type { Connection } from "./connection.js";
import type { PoolMatchedEvent } from "./pool-types.js";
import { resetIdCounter } from "./id.js";

function mockConnection(): Connection {
  return {
    clientId: "me",
    send: vi.fn(),
    sendAndWait: vi.fn(),
  } as unknown as Connection;
}

function enterResponse(payload: Record<string, unknown> = {}) {
  return {
    header: { id: "resp_1", resource: "pool", method: "enter", kind: "response" as const },
    payload: { status: "ok", pool: "lobby", ...payload },
  };
}

function poolEvent(method: string, payload: Record<string, unknown>) {
  return {
    header: { id: `evt_${method}`, resource: "pool", method, kind: "event" as const },
    payload,
  };
}

describe("Pool", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("starts with empty members", () => {
    const pool = new Pool(mockConnection());
    expect(pool.members$.value).toEqual([]);
  });

  it("enter() sends pool.enter frame and resolves with a typed result", async () => {
    const conn = mockConnection();
    const response = enterResponse({ mode: "auto", groupSize: 2 });
    vi.mocked(conn.sendAndWait).mockResolvedValue(response);

    const pool = new Pool(conn);
    const result = await pool.enter("lobby", { groupSize: 2 });

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({ resource: "pool", method: "enter" }),
        payload: expect.objectContaining({ pool: "lobby", groupSize: 2 }),
      }),
    );
    expect(result).toEqual({ pool: "lobby", members: [] });
  });

  it("enter() populates members$ from response in claim-based modes", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockResolvedValue(
      enterResponse({
        mode: "claim",
        groupSize: 2,
        members: [
          { id: "alice", attributes: { mood: "calm" } },
          { id: "bob", attributes: { mood: "wild" } },
        ],
      }),
    );

    const pool = new Pool(conn);
    await pool.enter("lobby", { groupSize: 2, mode: "claim" });

    expect(pool.members$.value).toEqual([
      { id: "alice", meta: { mood: "calm" } },
      { id: "bob", meta: { mood: "wild" } },
    ]);
  });

  it("enter() sends all options in the frame payload", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockResolvedValue(enterResponse());

    const pool = new Pool(conn);
    await pool.enter("lobby", {
      groupSize: 3,
      mode: "delegated",
      role: "matchmaker",
      meta: { region: "us" },
      filter: { language: "@self" },
      create: true,
    });

    // The SDK's `meta` is serialized to the pool wire's `attributes` name (§7).
    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: {
          pool: "lobby",
          groupSize: 3,
          mode: "delegated",
          role: "matchmaker",
          attributes: { region: "us" },
          filter: { language: "@self" },
          create: true,
        },
      }),
    );
  });

  it("enter() restores currentPool on failure so stray events are ignored (M7)", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockRejectedValue(new Error("timeout"));

    const pool = new Pool(conn);
    await expect(pool.enter("lobby", { groupSize: 2 })).rejects.toThrow("timeout");

    // The optimistic currentPool was rolled back to null, so a late event for
    // the never-entered pool must be dropped rather than mutating the roster.
    pool.handleFrame(poolEvent("member-joined", { pool: "lobby", member: { id: "ghost" } }));
    expect(pool.members$.value).toEqual([]);
  });

  describe("policy-based enter", () => {
    it("enter({ policy }) sends only policy + meta, no client pool config", async () => {
      const conn = mockConnection();
      vi.mocked(conn.sendAndWait).mockResolvedValue(enterResponse({ pool: "duos", mode: "auto" }));

      const pool = new Pool(conn);
      await pool.enter({ policy: "duos", meta: { language: "en" } });

      // SDK `meta` serializes to the pool wire's `attributes` (§7).
      expect(conn.sendAndWait).toHaveBeenCalledWith(
        expect.objectContaining({
          header: expect.objectContaining({ resource: "pool", method: "enter" }),
          payload: { policy: "duos", attributes: { language: "en" } },
        }),
      );
    });

    it("routes a matched event for a named policy's pool", async () => {
      const conn = mockConnection();
      vi.mocked(conn.sendAndWait).mockResolvedValue(enterResponse({ pool: "duos" }));

      const pool = new Pool(conn);
      await pool.enter({ policy: "duos" });

      const events: PoolMatchedEvent[] = [];
      pool.matched$.subscribe((e) => events.push(e));
      pool.handleFrame(poolEvent("matched", { pool: "duos", session: "dt-1", peers: [] }));

      expect(events).toHaveLength(1);
      expect(events[0].session).toBe("dt-1");
    });

    it("default-policy enter (no name) sends an empty payload and adopts the server pool", async () => {
      const conn = mockConnection();
      // enterResponse defaults to pool "lobby" — the server-resolved default policy.
      vi.mocked(conn.sendAndWait).mockResolvedValue(enterResponse());

      const pool = new Pool(conn);
      await pool.enter({});

      expect(conn.sendAndWait).toHaveBeenCalledWith(expect.objectContaining({ payload: {} }));

      // currentPool was reconciled from the response, so the match routes.
      const events: PoolMatchedEvent[] = [];
      pool.matched$.subscribe((e) => events.push(e));
      pool.handleFrame(poolEvent("matched", { pool: "lobby", session: "dt-2", peers: [] }));
      expect(events).toHaveLength(1);
    });

    it("enter({ policy }) rejects an empty policy name without sending", async () => {
      const conn = mockConnection();
      const pool = new Pool(conn);

      await expect(pool.enter({ policy: "" })).rejects.toThrow(
        "Policy name must be a non-empty string",
      );
      expect(conn.sendAndWait).not.toHaveBeenCalled();
    });
  });

  it("leave() sends pool.leave frame", () => {
    const conn = mockConnection();
    const pool = new Pool(conn);
    pool.leave("lobby");

    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({ resource: "pool", method: "leave" }),
        payload: { pool: "lobby" },
      }),
    );
  });

  it("claim() sends pool.claim frame", () => {
    const conn = mockConnection();
    const pool = new Pool(conn);
    pool.claim("lobby", "alice");

    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({ resource: "pool", method: "claim" }),
        payload: { pool: "lobby", target: "alice" },
      }),
    );
  });

  it("accept() sends pool.accept frame", () => {
    const conn = mockConnection();
    const pool = new Pool(conn);
    pool.accept("lobby", "alice");

    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({ resource: "pool", method: "accept" }),
        payload: { pool: "lobby", from: "alice" },
      }),
    );
  });

  it("reject() sends pool.reject frame", () => {
    const conn = mockConnection();
    const pool = new Pool(conn);
    pool.reject("lobby", "alice");

    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({ resource: "pool", method: "reject" }),
        payload: { pool: "lobby", from: "alice" },
      }),
    );
  });

  it("assign() sends pool.assign frame and resolves with a typed result", async () => {
    const conn = mockConnection();
    const response = {
      header: {
        id: "resp_1",
        resource: "pool",
        method: "assign",
        kind: "response",
        replyTo: "pool_1",
      },
      payload: {
        status: "ok",
        pool: "lobby",
        matched: [{ group: ["alice", "bob"], session: "dt-abc" }],
      },
    };
    vi.mocked(conn.sendAndWait).mockResolvedValue(response);

    const pool = new Pool(conn);
    const result = await pool.assign("lobby", [["alice", "bob"]]);

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({ resource: "pool", method: "assign" }),
        payload: { pool: "lobby", groups: [["alice", "bob"]] },
      }),
    );
    expect(result).toEqual({
      pool: "lobby",
      matched: [{ group: ["alice", "bob"], session: "dt-abc" }],
    });
  });

  it("members$ updates on member-joined", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockResolvedValue(enterResponse({ mode: "claim", groupSize: 2 }));

    const pool = new Pool(conn);
    await pool.enter("lobby", { groupSize: 2, mode: "claim" });

    pool.handleFrame(
      poolEvent("member-joined", {
        pool: "lobby",
        member: { id: "alice", attributes: { mood: "calm" } },
      }),
    );

    expect(pool.members$.value).toEqual([{ id: "alice", meta: { mood: "calm" } }]);
  });

  it("members$ updates on member-left", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockResolvedValue(
      enterResponse({ mode: "claim", groupSize: 2, members: [{ id: "alice" }, { id: "bob" }] }),
    );

    const pool = new Pool(conn);
    await pool.enter("lobby", { groupSize: 2, mode: "claim" });

    pool.handleFrame(
      poolEvent("member-left", { pool: "lobby", memberId: "alice", reason: "left" }),
    );
    expect(pool.members$.value).toEqual([{ id: "bob" }]);
  });

  it("matched$ emits on matched event", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockResolvedValue(enterResponse());

    const pool = new Pool(conn);
    await pool.enter("lobby", { groupSize: 2 });

    const events: PoolMatchedEvent[] = [];
    pool.matched$.subscribe((e) => events.push(e));

    pool.handleFrame(
      poolEvent("matched", {
        pool: "lobby",
        session: "dt-abc",
        peers: [
          { id: "me", attributes: {} },
          { id: "alice", attributes: {} },
        ],
      }),
    );

    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      pool: "lobby",
      session: "dt-abc",
      peers: [
        { id: "me", meta: {} },
        { id: "alice", meta: {} },
      ],
    });
  });

  it("matched$ clears state after matching", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockResolvedValue(enterResponse({ members: [{ id: "alice" }] }));

    const pool = new Pool(conn);
    await pool.enter("lobby", { groupSize: 2, mode: "claim" });
    expect(pool.members$.value).toHaveLength(1);

    pool.handleFrame(
      poolEvent("matched", {
        pool: "lobby",
        session: "dt-abc",
        peers: [{ id: "me" }, { id: "alice" }],
      }),
    );
    expect(pool.members$.value).toEqual([]);
  });

  it("ignores frames for other pools", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockResolvedValue(enterResponse());

    const pool = new Pool(conn);
    await pool.enter("lobby", { groupSize: 2 });

    pool.handleFrame(poolEvent("member-joined", { pool: "other-pool", member: { id: "alice" } }));
    expect(pool.members$.value).toEqual([]);
  });

  it("ignores frames without pool payload", () => {
    const pool = new Pool(mockConnection());
    pool.handleFrame(poolEvent("member-joined", { member: { id: "alice" } }));
    expect(pool.members$.value).toEqual([]);
  });

  it("proposal$ emits on proposal event", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockResolvedValue(enterResponse());

    const pool = new Pool(conn);
    await pool.enter("lobby", { groupSize: 2, mode: "propose" });

    const proposals: any[] = [];
    pool.proposal$.subscribe((p) => proposals.push(p));

    pool.handleFrame(
      poolEvent("proposal", { pool: "lobby", from: "alice", attributes: { mood: "calm" } }),
    );

    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toEqual({ pool: "lobby", from: "alice", meta: { mood: "calm" } });
  });

  it("claimRejected$ emits on claim-rejected event", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockResolvedValue(enterResponse());

    const pool = new Pool(conn);
    await pool.enter("lobby", { groupSize: 2, mode: "propose" });

    const rejections: any[] = [];
    pool.claimRejected$.subscribe((r) => rejections.push(r));

    pool.handleFrame(poolEvent("claim-rejected", { pool: "lobby", target: "bob" }));

    expect(rejections).toHaveLength(1);
    expect(rejections[0]).toEqual({ pool: "lobby", target: "bob" });
  });

  it("clear() resets member state", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockResolvedValue(enterResponse({ members: [{ id: "alice" }] }));

    const pool = new Pool(conn);
    await pool.enter("lobby", { groupSize: 2, mode: "claim" });
    expect(pool.members$.value).toHaveLength(1);

    pool.clear();
    expect(pool.members$.value).toEqual([]);
  });

  it("members$ notifies subscribers on changes", async () => {
    const conn = mockConnection();
    vi.mocked(conn.sendAndWait).mockResolvedValue(enterResponse());

    const pool = new Pool(conn);
    await pool.enter("lobby", { groupSize: 2, mode: "claim" });

    const updates: any[][] = [];
    pool.members$.subscribe((v) => updates.push(v));

    pool.handleFrame(poolEvent("member-joined", { pool: "lobby", member: { id: "alice" } }));
    pool.handleFrame(poolEvent("member-joined", { pool: "lobby", member: { id: "bob" } }));

    expect(updates).toHaveLength(2);
    expect(updates[0]).toEqual([{ id: "alice" }]);
    expect(updates[1]).toEqual([{ id: "alice" }, { id: "bob" }]);
  });

  describe("input validation", () => {
    it("enter() rejects an empty pool name without sending", async () => {
      const conn = mockConnection();
      const pool = new Pool(conn);

      await expect(pool.enter("", { groupSize: 2 })).rejects.toThrow(
        "Pool name must be a non-empty string",
      );
      expect(conn.sendAndWait).not.toHaveBeenCalled();
    });

    it("enter() rejects an invalid groupSize", async () => {
      const conn = mockConnection();
      const pool = new Pool(conn);

      await expect(pool.enter("lobby", { groupSize: 1 })).rejects.toThrow(
        "groupSize must be an integer of at least 2",
      );
      await expect(pool.enter("lobby", { groupSize: 2.5 })).rejects.toThrow(
        "groupSize must be an integer of at least 2",
      );
      expect(conn.sendAndWait).not.toHaveBeenCalled();
    });

    it("assign() rejects empty groups", async () => {
      const conn = mockConnection();
      const pool = new Pool(conn);

      await expect(pool.assign("lobby", [])).rejects.toThrow(
        "groups must be a non-empty array of member-id groups",
      );
      await expect(pool.assign("lobby", [[]])).rejects.toThrow(
        "groups groups must each be non-empty",
      );
      expect(conn.sendAndWait).not.toHaveBeenCalled();
    });

    it("leave()/claim()/accept()/reject() reject an empty pool name", () => {
      const conn = mockConnection();
      const pool = new Pool(conn);

      expect(() => pool.leave("")).toThrow("Pool name must be a non-empty string");
      expect(() => pool.claim("", "alice")).toThrow("Pool name must be a non-empty string");
      expect(() => pool.accept("lobby", "")).toThrow("From id must be a non-empty string");
      expect(() => pool.reject("", "alice")).toThrow("Pool name must be a non-empty string");
      expect(conn.send).not.toHaveBeenCalled();
    });
  });
});
