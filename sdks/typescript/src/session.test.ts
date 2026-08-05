import { describe, it, expect, vi, beforeEach } from "vitest";
import { Session } from "./session.js";
import type { Connection } from "./connection.js";
import type { StarfishFrame, ClientInfo, JoinSnapshot } from "./types.js";
import { resetIdCounter } from "./id.js";

function mockConnection(clientId: string = "me"): Connection {
  return {
    clientId,
    send: vi.fn(),
    sendAndWait: vi.fn(),
  } as unknown as Connection;
}

function clientInfo(id: string, name?: string): ClientInfo {
  return { id, name: name ?? id, role: "default" };
}

function joinResponse(payload: Record<string, unknown>): StarfishFrame {
  return {
    header: {
      id: "resp_1",
      resource: "session",
      method: "join",
      kind: "response",
      replyTo: "join_1",
    },
    payload,
  };
}

describe("Session", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("starts with no session", () => {
    const session = new Session(mockConnection());
    expect(session.current).toBeNull();
    expect(session.clients$.value).toEqual([]);
    expect(session.peers$.value).toEqual([]);
  });

  it("join() sends session.join and updates state from response", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);

    const clients = [clientInfo("me"), clientInfo("alice")];
    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: {
        id: "resp_1",
        resource: "session",
        method: "join",
        kind: "response",
        replyTo: "join_1",
      },
      payload: { clients },
    });

    const response = await session.join("room-1");

    const frame = vi.mocked(conn.sendAndWait).mock.calls[0][0];
    expect(frame).toMatchObject({
      header: expect.objectContaining({
        resource: "session",
        method: "join",
        session: "room-1",
      }),
    });
    // A bare join omits create (§6.2): the server treats a missing create as
    // false, so join is join-only unless the caller opts into creation.
    expect(frame.payload).not.toHaveProperty("create");
    expect(session.current).toBe("room-1");
    expect(response.header.method).toBe("join");
    expect(response.header.kind).toBe("response");
  });

  it("join() sends create: true only when the caller sets it", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);

    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: {
        id: "resp_1",
        resource: "session",
        method: "join",
        kind: "response",
        replyTo: "join_1",
      },
      payload: { clients: [] },
    });

    await session.join("room-1", { create: true });

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ create: true }),
      }),
    );
  });

  it("join() populates clients$ with all clients from response", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);

    const clients = [clientInfo("me"), clientInfo("alice"), clientInfo("bob")];
    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: {
        id: "resp_1",
        resource: "session",
        method: "join",
        kind: "response",
        replyTo: "join_1",
      },
      payload: { clients },
    });

    await session.join("room-1");

    expect(session.clients$.value).toHaveLength(3);
    expect(session.clients$.value.map((c) => c.id)).toEqual(["me", "alice", "bob"]);
  });

  it("peers$ excludes self from client list", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);

    const clients = [clientInfo("me"), clientInfo("alice"), clientInfo("bob")];
    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: {
        id: "resp_1",
        resource: "session",
        method: "join",
        kind: "response",
        replyTo: "join_1",
      },
      payload: { clients },
    });

    await session.join("room-1");

    expect(session.peers$.value).toHaveLength(2);
    expect(session.peers$.value.map((c) => c.id)).toEqual(["alice", "bob"]);
  });

  it("join() passes options to the frame payload", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);

    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: {
        id: "resp_1",
        resource: "session",
        method: "join",
        kind: "response",
        replyTo: "join_1",
      },
      payload: { clients: [] },
    });

    await session.join("room-1", {
      name: "Player1",
      role: "host",
      meta: { color: "red" },
      create: false,
    });

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: {
          name: "Player1",
          role: "host",
          meta: { color: "red" },
          create: false,
        },
      }),
    );
  });

  it("join() includes instance in the payload when provided", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);

    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: {
        id: "resp_1",
        resource: "session",
        method: "join",
        kind: "response",
        replyTo: "join_1",
      },
      payload: { clients: [] },
    });

    await session.join("show", { instance: "2026-07-27-evening" });

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ instance: "2026-07-27-evening" }),
      }),
    );
  });

  it("join() omits instance when not provided", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);

    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: {
        id: "resp_1",
        resource: "session",
        method: "join",
        kind: "response",
        replyTo: "join_1",
      },
      payload: { clients: [] },
    });

    await session.join("room-1");

    const frame = vi.mocked(conn.sendAndWait).mock.calls[0][0];
    expect(frame.payload).not.toHaveProperty("instance");
  });

  it("join() includes the snapshot request when provided (§6.5)", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);
    vi.mocked(conn.sendAndWait).mockResolvedValue(joinResponse({ clients: [] }));

    await session.join("show", { snapshot: { state: "values" } });

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ snapshot: { state: "values" } }),
      }),
    );
  });

  it("join() defaults a snapshot with no state mode to 'none'", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);
    vi.mocked(conn.sendAndWait).mockResolvedValue(joinResponse({ clients: [] }));

    await session.join("show", { snapshot: {} });

    expect(conn.sendAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ snapshot: { state: "none" } }),
      }),
    );
  });

  it("join() omits snapshot when not provided (§6.5 default)", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);
    vi.mocked(conn.sendAndWait).mockResolvedValue(joinResponse({ clients: [] }));

    await session.join("room-1");

    const frame = vi.mocked(conn.sendAndWait).mock.calls[0][0];
    expect(frame.payload).not.toHaveProperty("snapshot");
  });

  it("join() surfaces peer presence on the client list (§6.5)", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);
    vi.mocked(conn.sendAndWait).mockResolvedValue(
      joinResponse({
        clients: [
          { id: "me", name: "me", role: "default" },
          { id: "camera", name: "camera", role: "sensor", presence: { x: 0.4, y: 0.8 } },
        ],
      }),
    );

    await session.join("room-1");

    const camera = session.clients$.value.find((c) => c.id === "camera");
    expect(camera?.presence).toEqual({ x: 0.4, y: 0.8 });
  });

  it("join() returns the state snapshot on the response (§6.5)", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);
    vi.mocked(conn.sendAndWait).mockResolvedValue(
      joinResponse({
        clients: [],
        snapshot: { state: [{ key: "score", version: 3, value: { home: 1 } }] },
      }),
    );

    const response = await session.join("show", { snapshot: { state: "values" } });

    const snapshot = response.payload?.snapshot as JoinSnapshot;
    expect(snapshot.state).toEqual([{ key: "score", version: 3, value: { home: 1 } }]);
  });

  it("leave() clears session and client state", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);

    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: {
        id: "resp_1",
        resource: "session",
        method: "join",
        kind: "response",
        replyTo: "join_1",
      },
      payload: { clients: [clientInfo("me")] },
    });

    await session.join("room-1");
    session.leave();

    expect(session.current).toBeNull();
    expect(session.clients$.value).toEqual([]);
    expect(session.peers$.value).toEqual([]);
    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({
          resource: "session",
          method: "leave",
          session: "room-1",
        }),
      }),
    );
  });

  it("leave() is a no-op when not in a session", () => {
    const conn = mockConnection("me");
    const session = new Session(conn);

    session.leave();

    expect(conn.send).not.toHaveBeenCalled();
  });

  it("handleFrame client.connected adds a client", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);

    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: {
        id: "resp_1",
        resource: "session",
        method: "join",
        kind: "response",
        replyTo: "join_1",
      },
      payload: { clients: [clientInfo("me")] },
    });
    await session.join("room-1");

    session.handleFrame({
      header: {
        id: "evt_1",
        resource: "session",
        method: "connected",
        kind: "event",
        session: "room-1",
      },
      payload: { client: clientInfo("alice", "Alice") },
    });

    expect(session.clients$.value).toHaveLength(2);
    expect(session.peers$.value).toHaveLength(1);
    expect(session.peers$.value[0].id).toBe("alice");
  });

  it("handleFrame client.disconnected removes a client", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);

    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: {
        id: "resp_1",
        resource: "session",
        method: "join",
        kind: "response",
        replyTo: "join_1",
      },
      payload: { clients: [clientInfo("me"), clientInfo("alice")] },
    });
    await session.join("room-1");

    session.handleFrame({
      header: {
        id: "evt_1",
        resource: "session",
        method: "disconnected",
        kind: "event",
        session: "room-1",
      },
      payload: { clientId: "alice" },
    });

    expect(session.clients$.value).toHaveLength(1);
    expect(session.clients$.value[0].id).toBe("me");
    expect(session.peers$.value).toHaveLength(0);
  });

  it("re-joining a session replaces the client list", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);

    vi.mocked(conn.sendAndWait)
      .mockResolvedValueOnce({
        header: {
          id: "resp_1",
          resource: "session",
          method: "join",
          kind: "response",
          replyTo: "join_1",
        },
        payload: { clients: [clientInfo("me"), clientInfo("alice")] },
      })
      .mockResolvedValueOnce({
        header: {
          id: "resp_2",
          resource: "session",
          method: "join",
          kind: "response",
          replyTo: "join_2",
        },
        payload: { clients: [clientInfo("me"), clientInfo("bob")] },
      });

    await session.join("room-1");
    expect(session.clients$.value).toHaveLength(2);

    await session.join("room-2");
    expect(session.current).toBe("room-2");
    expect(session.clients$.value.map((c) => c.id)).toEqual(["me", "bob"]);
  });

  it("notifies subscribers when clients change", async () => {
    const conn = mockConnection("me");
    const session = new Session(conn);

    vi.mocked(conn.sendAndWait).mockResolvedValue({
      header: {
        id: "resp_1",
        resource: "session",
        method: "join",
        kind: "response",
        replyTo: "join_1",
      },
      payload: { clients: [clientInfo("me")] },
    });

    const clientUpdates: ClientInfo[][] = [];
    const peerUpdates: ClientInfo[][] = [];
    session.clients$.subscribe((v) => clientUpdates.push(v));
    session.peers$.subscribe((v) => peerUpdates.push(v));

    await session.join("room-1");

    session.handleFrame({
      header: {
        id: "evt_1",
        resource: "session",
        method: "connected",
        kind: "event",
        session: "room-1",
      },
      payload: { client: clientInfo("alice") },
    });

    // join + connect = 2 updates each
    expect(clientUpdates).toHaveLength(2);
    expect(peerUpdates).toHaveLength(2);
    expect(clientUpdates[1]).toHaveLength(2);
    expect(peerUpdates[1]).toHaveLength(1);
  });

  // --- boundary validation ---

  it("join() rejects an empty session name before sending", async () => {
    const conn = mockConnection();
    const session = new Session(conn);

    await expect(session.join("")).rejects.toThrow("Session name must be a non-empty string");
    await expect(session.join("   ")).rejects.toThrow("Session name must be a non-empty string");
    expect(conn.sendAndWait).not.toHaveBeenCalled();
  });

  it("join() rejects meta exceeding MAX_CLIENT_META_SIZE", async () => {
    const conn = mockConnection();
    const session = new Session(conn);
    const meta = { blob: "x".repeat(20 * 1024) };

    await expect(session.join("room-1", { meta })).rejects.toThrow("exceeds size limit");
    expect(conn.sendAndWait).not.toHaveBeenCalled();
  });
});
