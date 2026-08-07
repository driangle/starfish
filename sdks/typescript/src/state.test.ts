import { describe, it, expect, vi, beforeEach } from "vitest";
import { State } from "./state.js";
import { Session } from "./session.js";
import type { Connection } from "./connection.js";
import type { StarfishFrame, StateResult } from "./types.js";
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

function setResponse(overrides: Partial<StateResult> = {}): StarfishFrame {
  return {
    header: {
      id: "resp_1",
      resource: "state",
      method: "set",
      kind: "response",
      replyTo: "sset_1",
    },
    payload: {
      status: "ok",
      key: "score",
      scope: "session",
      value: { value: 42 },
      version: 1,
      ...overrides,
    },
  };
}

describe("State", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  // --- set() ---

  it("set() sends state.set frame and returns result", async () => {
    const conn = mockConnection();
    const state = new State(conn, mockSession());

    vi.mocked(conn.sendAndWait).mockResolvedValue(setResponse());

    const result = await state.set({
      key: "score",
      scope: "session",
      op: "replace",
      value: { value: 42 },
    });

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({
          resource: "state",
          method: "set",
          session: "room-1",
        }),
        payload: expect.objectContaining({
          key: "score",
          scope: "session",
          op: "replace",
          value: { value: 42 },
        }),
      }),
    );
    expect(result).toEqual({
      key: "score",
      scope: "session",
      value: { value: 42 },
      version: 1,
    });
  });

  it("set() includes expectedVersion for optimistic concurrency", async () => {
    const conn = mockConnection();
    const state = new State(conn, mockSession());

    vi.mocked(conn.sendAndWait).mockResolvedValue(setResponse({ version: 2 }));

    await state.set({
      key: "score",
      scope: "session",
      op: "merge",
      value: { bonus: 10 },
      expectedVersion: 1,
    });

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          expectedVersion: 1,
        }),
      }),
    );
  });

  it("set() omits value field when undefined (e.g. delete op)", async () => {
    const conn = mockConnection();
    const state = new State(conn, mockSession());

    vi.mocked(conn.sendAndWait).mockResolvedValue(setResponse({ value: undefined, version: 3 }));

    await state.set({
      key: "score",
      scope: "session",
      op: "delete",
    });

    const sentPayload = vi.mocked(conn.sendAndWait).mock.calls[0][0].payload;
    expect(sentPayload).not.toHaveProperty("value");
  });

  it("set() validates value size", async () => {
    const state = new State(mockConnection(), mockSession());
    const largeValue = "x".repeat(300_000);

    await expect(
      state.set({
        key: "big",
        scope: "session",
        op: "replace",
        value: largeValue,
      }),
    ).rejects.toThrow("exceeds size limit");
  });

  it("set() throws when not in a session", async () => {
    const state = new State(mockConnection(), mockSession(null));

    await expect(state.set({ key: "k", scope: "self", op: "replace", value: 1 })).rejects.toThrow(
      "Not in a session",
    );
  });

  // --- get() ---

  it("get() sends state.get frame and returns result", async () => {
    const conn = mockConnection();
    const state = new State(conn, mockSession());

    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: {
        id: "resp_1",
        resource: "state",
        method: "get",
        kind: "response",
        replyTo: "sget_1",
      },
      payload: {
        status: "ok",
        key: "score",
        scope: "session",
        value: { value: 42 },
        version: 1,
      },
    });

    const result = await state.get({ key: "score", scope: "session" });

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({
          resource: "state",
          method: "get",
          session: "room-1",
        }),
        payload: { key: "score", scope: "session" },
      }),
    );
    expect(result).toEqual({
      key: "score",
      scope: "session",
      value: { value: 42 },
      version: 1,
    });
  });

  it("get() throws when not in a session", async () => {
    const state = new State(mockConnection(), mockSession(null));

    await expect(state.get({ key: "k", scope: "self" })).rejects.toThrow("Not in a session");
  });

  // --- boundary + response validation ---

  it("set()/get() reject an empty key before sending", async () => {
    const conn = mockConnection();
    const state = new State(conn, mockSession());

    await expect(state.set({ key: "", scope: "self", op: "replace", value: 1 })).rejects.toThrow(
      "State key must be a non-empty string",
    );
    await expect(state.get({ key: "  ", scope: "self" })).rejects.toThrow(
      "State key must be a non-empty string",
    );
    expect(conn.sendAndWait).not.toHaveBeenCalled();
  });

  it("set() surfaces a malformed response as MALFORMED_RESPONSE, not a TypeError", async () => {
    const conn = mockConnection();
    const state = new State(conn, mockSession());
    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: { id: "r", resource: "state", method: "set", kind: "response" },
    });

    await expect(
      state.set({ key: "score", scope: "self", op: "replace", value: 1 }),
    ).rejects.toThrow("server response had no payload");
  });

  it("get() rejects a response with a wrong-typed version field", async () => {
    const conn = mockConnection();
    const state = new State(conn, mockSession());
    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: { id: "r", resource: "state", method: "get", kind: "response" },
      payload: { key: "score", scope: "session", value: 1, version: "not-a-number" },
    });

    await expect(state.get({ key: "score", scope: "session" })).rejects.toThrow(
      'expected "version" to be a number',
    );
  });

  it("get() rejects a response with an unexpected scope value", async () => {
    const conn = mockConnection();
    const state = new State(conn, mockSession());
    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: { id: "r", resource: "state", method: "get", kind: "response" },
      payload: { key: "score", scope: "global", value: 1, version: 1 },
    });

    await expect(state.get({ key: "score", scope: "session" })).rejects.toThrow(
      'unexpected scope "global"',
    );
  });

  // --- state.changed handling ---

  it("handleFrame emits state.changed to changes$", () => {
    const state = new State(mockConnection(), mockSession());
    const cb = vi.fn();
    state.changes$.subscribe(cb);

    state.handleFrame({
      header: {
        id: "evt_1",
        resource: "state",
        method: "changed",
        kind: "event",
      },
      payload: {
        key: "score",
        scope: "session",
        value: { value: 99 },
        version: 5,
      },
    });

    expect(cb).toHaveBeenCalledWith({
      key: "score",
      scope: "session",
      value: { value: 99 },
      version: 5,
    });
  });

  it("handleFrame surfaces op and updatedBy from a state.changed event", () => {
    const state = new State(mockConnection(), mockSession());
    const cb = vi.fn();
    state.changes$.subscribe(cb);

    state.handleFrame({
      header: {
        id: "evt_1",
        resource: "state",
        method: "changed",
        kind: "event",
      },
      payload: {
        key: "score",
        scope: "session",
        op: "counter.add",
        value: 12,
        version: 3,
        updatedBy: "client_a7f3",
      },
    });

    expect(cb).toHaveBeenCalledWith({
      key: "score",
      scope: "session",
      value: 12,
      version: 3,
      op: "counter.add",
      updatedBy: "client_a7f3",
    });
  });

  it("handleFrame routes state.changed to key-specific stream", () => {
    const state = new State(mockConnection(), mockSession());
    const scoreCb = vi.fn();
    const healthCb = vi.fn();
    state.keyChanges$("score").subscribe(scoreCb);
    state.keyChanges$("health").subscribe(healthCb);

    state.handleFrame({
      header: {
        id: "evt_1",
        resource: "state",
        method: "changed",
        kind: "event",
      },
      payload: { key: "score", scope: "session", value: 100, version: 2 },
    });

    expect(scoreCb).toHaveBeenCalledTimes(1);
    expect(healthCb).not.toHaveBeenCalled();
  });

  it("handleFrame ignores non-state.changed frames", () => {
    const state = new State(mockConnection(), mockSession());
    const cb = vi.fn();
    state.changes$.subscribe(cb);

    state.handleFrame({
      header: {
        id: "evt_1",
        resource: "session",
        method: "connected",
        kind: "event",
      },
      payload: { key: "score" },
    });

    expect(cb).not.toHaveBeenCalled();
  });

  it("handleFrame ignores state.changed without payload", () => {
    const state = new State(mockConnection(), mockSession());
    const cb = vi.fn();
    state.changes$.subscribe(cb);

    state.handleFrame({
      header: {
        id: "evt_1",
        resource: "state",
        method: "changed",
        kind: "event",
      },
    });

    expect(cb).not.toHaveBeenCalled();
  });

  it("keyChanges$() returns the same stream for the same key", () => {
    const state = new State(mockConnection(), mockSession());
    expect(state.keyChanges$("score")).toBe(state.keyChanges$("score"));
  });

  it("keyChanges$() returns different streams for different keys", () => {
    const state = new State(mockConnection(), mockSession());
    expect(state.keyChanges$("score")).not.toBe(state.keyChanges$("health"));
  });
});
