import { describe, it, expect, vi, beforeEach } from "vitest";
import { Presence } from "./presence.js";
import { Session } from "./session.js";
import type { Connection } from "./connection.js";
import { EventStream } from "./emitter.js";
import { resetIdCounter } from "./id.js";

function mockConnection(): Connection {
  return {
    clientId: "me",
    send: vi.fn(),
    sendAndWait: vi.fn(),
  } as unknown as Connection;
}

function mockSession(current: string | null = "room-1"): Session {
  return { current, joined$: new EventStream() } as unknown as Session;
}

describe("Presence", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("starts with empty presence map", () => {
    const presence = new Presence(mockConnection(), mockSession());
    expect(presence.presence$.value.size).toBe(0);
  });

  it("set() sends presence.set frame", () => {
    const conn = mockConnection();
    const presence = new Presence(conn, mockSession());

    presence.set({ status: "online", color: "blue" });

    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({
          resource: "presence",
          method: "set",
          session: "room-1",
        }),
        payload: { status: "online", color: "blue" },
      }),
    );
  });

  it("seed() populates presence$ from a join client list (§6.5)", () => {
    const presence = new Presence(mockConnection(), mockSession());

    presence.seed([
      { id: "me", presence: { x: 0.1 } },
      { id: "camera", presence: { x: 0.4, y: 0.8 } },
      { id: "lonely" },
    ]);

    // Self is skipped (presence$ tracks peers); a peer without presence is omitted.
    expect(presence.presence$.value.size).toBe(1);
    expect(presence.presence$.value.get("camera")).toEqual({ x: 0.4, y: 0.8 });
    expect(presence.presence$.value.has("me")).toBe(false);
    expect(presence.presence$.value.has("lonely")).toBe(false);
  });

  it("seed() leaves presence$ untouched when no peer carries presence", () => {
    const presence = new Presence(mockConnection(), mockSession());
    const before = presence.presence$.value;

    presence.seed([{ id: "camera" }]);

    expect(presence.presence$.value).toBe(before);
  });

  it("set() throws when not in a session", () => {
    const presence = new Presence(mockConnection(), mockSession(null));

    expect(() => presence.set({ status: "online" })).toThrow("Not in a session");
  });

  it("set() validates payload size", () => {
    const presence = new Presence(mockConnection(), mockSession());
    const largePayload = { data: "x".repeat(10_000) };

    expect(() => presence.set(largePayload)).toThrow("exceeds size limit");
  });

  it("handleFrame presence.updated tracks peer presence", () => {
    const presence = new Presence(mockConnection(), mockSession());

    presence.handleFrame({
      header: {
        id: "evt_1",
        resource: "presence",
        method: "updated",
        kind: "event",
        from: "alice",
      },
      payload: { status: "away" },
    });

    expect(presence.presence$.value.get("alice")).toEqual({ status: "away" });
  });

  it("handleFrame updates existing presence", () => {
    const presence = new Presence(mockConnection(), mockSession());

    presence.handleFrame({
      header: {
        id: "evt_1",
        resource: "presence",
        method: "updated",
        kind: "event",
        from: "alice",
      },
      payload: { status: "online" },
    });

    presence.handleFrame({
      header: {
        id: "evt_2",
        resource: "presence",
        method: "updated",
        kind: "event",
        from: "alice",
      },
      payload: { status: "away" },
    });

    expect(presence.presence$.value.get("alice")).toEqual({ status: "away" });
  });

  it("handleFrame tracks multiple clients", () => {
    const presence = new Presence(mockConnection(), mockSession());

    presence.handleFrame({
      header: {
        id: "evt_1",
        resource: "presence",
        method: "updated",
        kind: "event",
        from: "alice",
      },
      payload: { status: "online" },
    });

    presence.handleFrame({
      header: {
        id: "evt_2",
        resource: "presence",
        method: "updated",
        kind: "event",
        from: "bob",
      },
      payload: { status: "busy" },
    });

    expect(presence.presence$.value.size).toBe(2);
    expect(presence.presence$.value.get("bob")).toEqual({ status: "busy" });
  });

  it("handleFrame ignores frames without from field", () => {
    const presence = new Presence(mockConnection(), mockSession());

    presence.handleFrame({
      header: {
        id: "evt_1",
        resource: "presence",
        method: "updated",
        kind: "event",
      },
      payload: { status: "online" },
    });

    expect(presence.presence$.value.size).toBe(0);
  });

  it("handleFrame ignores non-presence frames", () => {
    const presence = new Presence(mockConnection(), mockSession());

    presence.handleFrame({
      header: {
        id: "evt_1",
        resource: "session",
        method: "connected",
        kind: "event",
        from: "alice",
      },
      payload: {},
    });

    expect(presence.presence$.value.size).toBe(0);
  });

  it("notifies subscribers on presence changes", () => {
    const presence = new Presence(mockConnection(), mockSession());
    const updates: Map<string, any>[] = [];
    presence.presence$.subscribe((v) => updates.push(v));

    presence.handleFrame({
      header: {
        id: "evt_1",
        resource: "presence",
        method: "updated",
        kind: "event",
        from: "alice",
      },
      payload: { status: "online" },
    });

    expect(updates).toHaveLength(1);
    expect(updates[0].get("alice")).toEqual({ status: "online" });
  });

  it("emits a new Map instance on each update (immutable)", () => {
    const presence = new Presence(mockConnection(), mockSession());
    const maps: Map<string, any>[] = [];
    presence.presence$.subscribe((v) => maps.push(v));

    presence.handleFrame({
      header: {
        id: "evt_1",
        resource: "presence",
        method: "updated",
        kind: "event",
        from: "alice",
      },
      payload: { status: "online" },
    });

    presence.handleFrame({
      header: {
        id: "evt_2",
        resource: "presence",
        method: "updated",
        kind: "event",
        from: "bob",
      },
      payload: { status: "away" },
    });

    expect(maps).toHaveLength(2);
    expect(maps[0]).not.toBe(maps[1]);
  });

  it("clear() resets all presence state", () => {
    const presence = new Presence(mockConnection(), mockSession());

    presence.handleFrame({
      header: {
        id: "evt_1",
        resource: "presence",
        method: "updated",
        kind: "event",
        from: "alice",
      },
      payload: { status: "online" },
    });

    presence.clear();

    expect(presence.presence$.value.size).toBe(0);
  });
});
