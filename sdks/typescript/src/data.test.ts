import { describe, it, expect, vi, beforeEach } from "vitest";
import { Data } from "./data.js";
import { Session } from "./session.js";
import type { Connection } from "./connection.js";
import type { StarfishFrame, DataResult } from "./types.js";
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

function saveResponse(overrides: Partial<DataResult> = {}): StarfishFrame {
  return {
    header: {
      id: "resp_1",
      resource: "data",
      method: "save",
      kind: "response",
      replyTo: "dsave_1",
    },
    payload: {
      status: "ok",
      key: "score",
      scope: "session",
      data: { value: 42 },
      version: 1,
      ...overrides,
    },
  };
}

describe("Data", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  // --- save() ---

  it("save() sends data.save frame and returns result", async () => {
    const conn = mockConnection();
    const data = new Data(conn, mockSession());

    vi.mocked(conn.sendAndWait).mockResolvedValue(saveResponse());

    const result = await data.save({
      key: "score",
      scope: "session",
      op: "replace",
      data: { value: 42 },
    });

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({
          resource: "data",
          method: "save",
          session: "room-1",
        }),
        payload: expect.objectContaining({
          key: "score",
          scope: "session",
          op: "replace",
          data: { value: 42 },
        }),
      }),
    );
    expect(result).toEqual({
      key: "score",
      scope: "session",
      data: { value: 42 },
      version: 1,
    });
  });

  it("save() includes expectedVersion for optimistic concurrency", async () => {
    const conn = mockConnection();
    const data = new Data(conn, mockSession());

    vi.mocked(conn.sendAndWait).mockResolvedValue(saveResponse({ version: 2 }));

    await data.save({
      key: "score",
      scope: "session",
      op: "merge",
      data: { bonus: 10 },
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

  it("save() omits data field when undefined (e.g. delete op)", async () => {
    const conn = mockConnection();
    const data = new Data(conn, mockSession());

    vi.mocked(conn.sendAndWait).mockResolvedValue(saveResponse({ data: undefined, version: 3 }));

    await data.save({
      key: "score",
      scope: "session",
      op: "delete",
    });

    const sentPayload = vi.mocked(conn.sendAndWait).mock.calls[0][0].payload;
    expect(sentPayload).not.toHaveProperty("data");
  });

  it("save() validates data size", async () => {
    const data = new Data(mockConnection(), mockSession());
    const largeData = "x".repeat(300_000);

    await expect(
      data.save({
        key: "big",
        scope: "session",
        op: "replace",
        data: largeData,
      }),
    ).rejects.toThrow("exceeds size limit");
  });

  it("save() throws when not in a session", async () => {
    const data = new Data(mockConnection(), mockSession(null));

    await expect(data.save({ key: "k", scope: "self", op: "replace", data: 1 })).rejects.toThrow(
      "Not in a session",
    );
  });

  // --- get() ---

  it("get() sends data.get frame and returns result", async () => {
    const conn = mockConnection();
    const data = new Data(conn, mockSession());

    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: {
        id: "resp_1",
        resource: "data",
        method: "get",
        kind: "response",
        replyTo: "dget_1",
      },
      payload: {
        status: "ok",
        key: "score",
        scope: "session",
        data: { value: 42 },
        version: 1,
      },
    });

    const result = await data.get({ key: "score", scope: "session" });

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({
          resource: "data",
          method: "get",
          session: "room-1",
        }),
        payload: { key: "score", scope: "session" },
      }),
    );
    expect(result).toEqual({
      key: "score",
      scope: "session",
      data: { value: 42 },
      version: 1,
    });
  });

  it("get() throws when not in a session", async () => {
    const data = new Data(mockConnection(), mockSession(null));

    await expect(data.get({ key: "k", scope: "self" })).rejects.toThrow("Not in a session");
  });

  // --- boundary + response validation ---

  it("save()/get() reject an empty key before sending", async () => {
    const conn = mockConnection();
    const data = new Data(conn, mockSession());

    await expect(data.save({ key: "", scope: "self", op: "replace", data: 1 })).rejects.toThrow(
      "Data key must be a non-empty string",
    );
    await expect(data.get({ key: "  ", scope: "self" })).rejects.toThrow(
      "Data key must be a non-empty string",
    );
    expect(conn.sendAndWait).not.toHaveBeenCalled();
  });

  it("save() surfaces a malformed response as MALFORMED_RESPONSE, not a TypeError", async () => {
    const conn = mockConnection();
    const data = new Data(conn, mockSession());
    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: { id: "r", resource: "data", method: "save", kind: "response" },
    });

    await expect(
      data.save({ key: "score", scope: "self", op: "replace", data: 1 }),
    ).rejects.toThrow("server response had no payload");
  });

  it("get() rejects a response with a wrong-typed version field", async () => {
    const conn = mockConnection();
    const data = new Data(conn, mockSession());
    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: { id: "r", resource: "data", method: "get", kind: "response" },
      payload: { key: "score", scope: "session", data: 1, version: "not-a-number" },
    });

    await expect(data.get({ key: "score", scope: "session" })).rejects.toThrow(
      'expected "version" to be a number',
    );
  });

  it("get() rejects a response with an unexpected scope value", async () => {
    const conn = mockConnection();
    const data = new Data(conn, mockSession());
    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: { id: "r", resource: "data", method: "get", kind: "response" },
      payload: { key: "score", scope: "global", data: 1, version: 1 },
    });

    await expect(data.get({ key: "score", scope: "session" })).rejects.toThrow(
      'unexpected scope "global"',
    );
  });

  // --- data.changed handling ---

  it("handleFrame emits data.changed to changed$", () => {
    const data = new Data(mockConnection(), mockSession());
    const cb = vi.fn();
    data.changed$.subscribe(cb);

    data.handleFrame({
      header: {
        id: "evt_1",
        resource: "data",
        method: "changed",
        kind: "event",
      },
      payload: {
        key: "score",
        scope: "session",
        data: { value: 99 },
        version: 5,
      },
    });

    expect(cb).toHaveBeenCalledWith({
      key: "score",
      scope: "session",
      data: { value: 99 },
      version: 5,
    });
  });

  it("handleFrame surfaces op and updatedBy from a data.changed event", () => {
    const data = new Data(mockConnection(), mockSession());
    const cb = vi.fn();
    data.changed$.subscribe(cb);

    data.handleFrame({
      header: {
        id: "evt_1",
        resource: "data",
        method: "changed",
        kind: "event",
      },
      payload: {
        key: "score",
        scope: "session",
        op: "counter.add",
        data: 12,
        version: 3,
        updatedBy: "client_a7f3",
      },
    });

    expect(cb).toHaveBeenCalledWith({
      key: "score",
      scope: "session",
      data: 12,
      version: 3,
      op: "counter.add",
      updatedBy: "client_a7f3",
    });
  });

  it("handleFrame routes data.changed to key-specific stream", () => {
    const data = new Data(mockConnection(), mockSession());
    const scoreCb = vi.fn();
    const healthCb = vi.fn();
    data.key$("score").subscribe(scoreCb);
    data.key$("health").subscribe(healthCb);

    data.handleFrame({
      header: {
        id: "evt_1",
        resource: "data",
        method: "changed",
        kind: "event",
      },
      payload: { key: "score", scope: "session", data: 100, version: 2 },
    });

    expect(scoreCb).toHaveBeenCalledTimes(1);
    expect(healthCb).not.toHaveBeenCalled();
  });

  it("handleFrame ignores non-data.changed frames", () => {
    const data = new Data(mockConnection(), mockSession());
    const cb = vi.fn();
    data.changed$.subscribe(cb);

    data.handleFrame({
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

  it("handleFrame ignores data.changed without payload", () => {
    const data = new Data(mockConnection(), mockSession());
    const cb = vi.fn();
    data.changed$.subscribe(cb);

    data.handleFrame({
      header: {
        id: "evt_1",
        resource: "data",
        method: "changed",
        kind: "event",
      },
    });

    expect(cb).not.toHaveBeenCalled();
  });

  it("key$() returns the same stream for the same key", () => {
    const data = new Data(mockConnection(), mockSession());
    expect(data.key$("score")).toBe(data.key$("score"));
  });

  it("key$() returns different streams for different keys", () => {
    const data = new Data(mockConnection(), mockSession());
    expect(data.key$("score")).not.toBe(data.key$("health"));
  });
});
