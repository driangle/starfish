import { describe, it, expect, vi, beforeEach } from "vitest";
import { State } from "./state.js";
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
    header: { id: "evt", resource: "state", method: "changed", kind: "event" },
    payload: { key, scope, value: 1, version: 1 },
  };
}

/** Builds a State whose subscribe() resolves, then subscribes to `options`. */
async function subscribed(
  conn: Connection,
  options: { keys?: string[]; prefixes?: string[] },
): Promise<State> {
  const state = new State(conn, mockSession());
  vi.mocked(conn.sendAndWait).mockResolvedValue({
    header: { id: "r", resource: "state", method: "subscribe", kind: "response" },
    payload: { status: "ok" },
  });
  await state.subscribe(options);
  return state;
}

describe("State per-key subscription (§12.4)", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("subscribe() rejects when neither keys nor prefixes are given", async () => {
    const conn = mockConnection();
    const state = new State(conn, mockSession());

    await expect(state.subscribe({})).rejects.toThrow("at least one key or prefix");
    expect(conn.sendAndWait).not.toHaveBeenCalled();
  });

  it("subscribe() sends a state.subscribe frame with session scope, keys and prefixes", async () => {
    const conn = mockConnection();
    await subscribed(conn, { keys: ["score"], prefixes: ["sketch/"] });

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({
          resource: "state",
          method: "subscribe",
          session: "room-1",
        }),
        payload: { scope: "session", keys: ["score"], prefixes: ["sketch/"] },
      }),
    );
  });

  it("delivers only exact-key matches once subscribed", async () => {
    const state = await subscribed(mockConnection(), { keys: ["score"] });
    const all = vi.fn();
    const score = vi.fn();
    const health = vi.fn();
    state.changes$.subscribe(all);
    state.keyChanges$("score").subscribe(score);
    state.keyChanges$("health").subscribe(health);

    state.handleFrame(changedFrame("score"));
    state.handleFrame(changedFrame("health"));

    expect(score).toHaveBeenCalledTimes(1);
    expect(health).not.toHaveBeenCalled();
    expect(all).toHaveBeenCalledTimes(1);
  });

  it("delivers prefix matches but not non-matching keys", async () => {
    const state = await subscribed(mockConnection(), { prefixes: ["sketch/"] });
    const cb = vi.fn();
    state.changes$.subscribe(cb);

    state.handleFrame(changedFrame("sketch/1"));
    state.handleFrame(changedFrame("board"));

    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ key: "sketch/1" }));
  });

  it("delivers every change when there is no subscription (firehose)", () => {
    const state = new State(mockConnection(), mockSession());
    const cb = vi.fn();
    state.changes$.subscribe(cb);

    state.handleFrame(changedFrame("anything"));
    state.handleFrame(changedFrame("else"));

    expect(cb).toHaveBeenCalledTimes(2);
  });

  it("always delivers self-scoped changes even with an active subscription", async () => {
    const state = await subscribed(mockConnection(), { keys: ["score"] });
    const cb = vi.fn();
    state.changes$.subscribe(cb);

    state.handleFrame(changedFrame("private", "self"));

    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("subscribe() is additive: the set is the union across calls", async () => {
    const conn = mockConnection();
    const state = await subscribed(conn, { keys: ["score"] });
    await state.subscribe({ keys: ["health"] });
    const cb = vi.fn();
    state.changes$.subscribe(cb);

    state.handleFrame(changedFrame("score"));
    state.handleFrame(changedFrame("health"));
    state.handleFrame(changedFrame("mana"));

    expect(cb).toHaveBeenCalledTimes(2);
  });

  it("unsubscribe(keys) removes only those keys and sends a fire-and-forget frame", async () => {
    const conn = mockConnection();
    const state = await subscribed(conn, { keys: ["score", "health"] });

    state.unsubscribe({ keys: ["score"] });

    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({ resource: "state", method: "unsubscribe" }),
        payload: { scope: "session", keys: ["score"] },
      }),
    );

    const cb = vi.fn();
    state.changes$.subscribe(cb);
    state.handleFrame(changedFrame("score"));
    state.handleFrame(changedFrame("health"));
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(expect.objectContaining({ key: "health" }));
  });

  it("unsubscribe() with no args clears all subscriptions (back to firehose)", async () => {
    const state = await subscribed(mockConnection(), { keys: ["score"], prefixes: ["sketch/"] });

    state.unsubscribe();

    const cb = vi.fn();
    state.changes$.subscribe(cb);
    state.handleFrame(changedFrame("anything"));
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("resubscribe() replays the whole set as one additive state.subscribe", async () => {
    const conn = mockConnection();
    const state = await subscribed(conn, { keys: ["score"], prefixes: ["sketch/"] });
    vi.mocked(conn.send).mockClear();

    state.resubscribe();

    expect(conn.send).toHaveBeenCalledTimes(1);
    const frame = vi.mocked(conn.send).mock.calls[0][0];
    expect(frame.header).toMatchObject({ resource: "state", method: "subscribe" });
    expect(frame.payload).toMatchObject({ scope: "session" });
    expect(frame.payload?.keys).toEqual(expect.arrayContaining(["score"]));
    expect(frame.payload?.prefixes).toEqual(expect.arrayContaining(["sketch/"]));
  });

  it("resubscribe() is a no-op when there are no subscriptions", () => {
    const conn = mockConnection();
    const state = new State(conn, mockSession());

    state.resubscribe();

    expect(conn.send).not.toHaveBeenCalled();
  });

  it("replays subscriptions when the connection welcome reports a resume", async () => {
    const conn = mockConnection();
    const state = await subscribed(conn, { keys: ["score"] });
    vi.mocked(conn.send).mockClear();

    conn.welcome$.emit({
      header: { id: "w", resource: "client", method: "welcome", kind: "response" },
      payload: { resumed: true },
    });

    expect(conn.send).toHaveBeenCalledTimes(1);
    expect(vi.mocked(conn.send).mock.calls[0][0].header).toMatchObject({
      resource: "state",
      method: "subscribe",
    });
  });

  it("does not replay subscriptions on a non-resumed welcome", async () => {
    const conn = mockConnection();
    const state = await subscribed(conn, { keys: ["score"] });
    vi.mocked(conn.send).mockClear();

    conn.welcome$.emit({
      header: { id: "w", resource: "client", method: "welcome", kind: "response" },
      payload: { status: "ok" },
    });
    void state;

    expect(conn.send).not.toHaveBeenCalled();
  });
});
