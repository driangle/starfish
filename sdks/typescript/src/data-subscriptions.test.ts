import { describe, it, expect, vi, beforeEach } from "vitest";
import { Data } from "./data.js";
import { Session } from "./session.js";
import type { Connection } from "./connection.js";
import type { StarfishFrame } from "./types.js";
import { EventStream } from "./emitter.js";
import { resetIdCounter } from "./id.js";

function mockConnection(): Connection {
  return {
    clientId: "me",
    send: vi.fn(),
    sendAndWait: vi.fn(),
    welcome$: new EventStream<StarfishFrame>(),
  } as unknown as Connection;
}

function mockSession(current: string | null = "room-1"): Session {
  return { current } as unknown as Session;
}

function changedFrame(key: string, scope: "self" | "session" = "session"): StarfishFrame {
  return {
    header: { id: "evt", resource: "data", method: "changed", kind: "event" },
    payload: { key, scope, data: 1, version: 1 },
  };
}

/** Builds a Data whose subscribe() resolves, then subscribes to `options`. */
async function subscribed(
  conn: Connection,
  options: { keys?: string[]; prefixes?: string[] },
): Promise<Data> {
  const data = new Data(conn, mockSession());
  vi.mocked(conn.sendAndWait).mockResolvedValue({
    header: { id: "r", resource: "data", method: "subscribe", kind: "response" },
    payload: { status: "ok" },
  });
  await data.subscribe(options);
  return data;
}

describe("Data per-key subscription (§12.4)", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("subscribe() rejects when neither keys nor prefixes are given", async () => {
    const conn = mockConnection();
    const data = new Data(conn, mockSession());

    await expect(data.subscribe({})).rejects.toThrow("at least one key or prefix");
    expect(conn.sendAndWait).not.toHaveBeenCalled();
  });

  it("subscribe() sends a data.subscribe frame with session scope, keys and prefixes", async () => {
    const conn = mockConnection();
    await subscribed(conn, { keys: ["score"], prefixes: ["sketch/"] });

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({
          resource: "data",
          method: "subscribe",
          session: "room-1",
        }),
        payload: { scope: "session", keys: ["score"], prefixes: ["sketch/"] },
      }),
    );
  });

  it("delivers only exact-key matches once subscribed", async () => {
    const data = await subscribed(mockConnection(), { keys: ["score"] });
    const all = vi.fn();
    const score = vi.fn();
    const health = vi.fn();
    data.changed$.subscribe(all);
    data.key$("score").subscribe(score);
    data.key$("health").subscribe(health);

    data.handleFrame(changedFrame("score"));
    data.handleFrame(changedFrame("health"));

    expect(score).toHaveBeenCalledTimes(1);
    expect(health).not.toHaveBeenCalled();
    expect(all).toHaveBeenCalledTimes(1);
  });

  it("delivers prefix matches but not non-matching keys", async () => {
    const data = await subscribed(mockConnection(), { prefixes: ["sketch/"] });
    const cb = vi.fn();
    data.changed$.subscribe(cb);

    data.handleFrame(changedFrame("sketch/1"));
    data.handleFrame(changedFrame("board"));

    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ key: "sketch/1" }));
  });

  it("delivers every change when there is no subscription (firehose)", () => {
    const data = new Data(mockConnection(), mockSession());
    const cb = vi.fn();
    data.changed$.subscribe(cb);

    data.handleFrame(changedFrame("anything"));
    data.handleFrame(changedFrame("else"));

    expect(cb).toHaveBeenCalledTimes(2);
  });

  it("always delivers self-scoped changes even with an active subscription", async () => {
    const data = await subscribed(mockConnection(), { keys: ["score"] });
    const cb = vi.fn();
    data.changed$.subscribe(cb);

    data.handleFrame(changedFrame("private", "self"));

    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("subscribe() is additive: the set is the union across calls", async () => {
    const conn = mockConnection();
    const data = await subscribed(conn, { keys: ["score"] });
    await data.subscribe({ keys: ["health"] });
    const cb = vi.fn();
    data.changed$.subscribe(cb);

    data.handleFrame(changedFrame("score"));
    data.handleFrame(changedFrame("health"));
    data.handleFrame(changedFrame("mana"));

    expect(cb).toHaveBeenCalledTimes(2);
  });

  it("unsubscribe(keys) removes only those keys and sends a fire-and-forget frame", async () => {
    const conn = mockConnection();
    const data = await subscribed(conn, { keys: ["score", "health"] });

    data.unsubscribe({ keys: ["score"] });

    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({ resource: "data", method: "unsubscribe" }),
        payload: { scope: "session", keys: ["score"] },
      }),
    );

    const cb = vi.fn();
    data.changed$.subscribe(cb);
    data.handleFrame(changedFrame("score"));
    data.handleFrame(changedFrame("health"));
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ key: "health" }));
  });

  it("unsubscribe() with no args clears all subscriptions (back to firehose)", async () => {
    const data = await subscribed(mockConnection(), { keys: ["score"], prefixes: ["sketch/"] });

    data.unsubscribe();

    const cb = vi.fn();
    data.changed$.subscribe(cb);
    data.handleFrame(changedFrame("anything"));
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("resubscribe() replays the whole set as one additive data.subscribe", async () => {
    const conn = mockConnection();
    const data = await subscribed(conn, { keys: ["score"], prefixes: ["sketch/"] });
    vi.mocked(conn.send).mockClear();

    data.resubscribe();

    expect(conn.send).toHaveBeenCalledTimes(1);
    const frame = vi.mocked(conn.send).mock.calls[0][0];
    expect(frame.header).toMatchObject({ resource: "data", method: "subscribe" });
    expect(frame.payload).toMatchObject({ scope: "session" });
    expect(frame.payload?.keys).toEqual(expect.arrayContaining(["score"]));
    expect(frame.payload?.prefixes).toEqual(expect.arrayContaining(["sketch/"]));
  });

  it("resubscribe() is a no-op when there are no subscriptions", () => {
    const conn = mockConnection();
    const data = new Data(conn, mockSession());

    data.resubscribe();

    expect(conn.send).not.toHaveBeenCalled();
  });

  it("replays subscriptions when the connection welcome reports a resume", async () => {
    const conn = mockConnection();
    const data = await subscribed(conn, { keys: ["score"] });
    vi.mocked(conn.send).mockClear();

    conn.welcome$.emit({
      header: { id: "w", resource: "client", method: "welcome", kind: "response" },
      payload: { resumed: true },
    });

    expect(conn.send).toHaveBeenCalledTimes(1);
    expect(vi.mocked(conn.send).mock.calls[0][0].header).toMatchObject({
      resource: "data",
      method: "subscribe",
    });
  });

  it("does not replay subscriptions on a non-resumed welcome", async () => {
    const conn = mockConnection();
    const data = await subscribed(conn, { keys: ["score"] });
    vi.mocked(conn.send).mockClear();

    conn.welcome$.emit({
      header: { id: "w", resource: "client", method: "welcome", kind: "response" },
      payload: { status: "ok" },
    });
    void data;

    expect(conn.send).not.toHaveBeenCalled();
  });
});
