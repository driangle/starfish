import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { StarfishClient } from "./client.js";
import type { WebSocketLike, StarfishFrame } from "./types.js";
import { resetIdCounter } from "./id.js";

/**
 * In-memory WebSocket that auto-replies to `hello` (welcome) and `join`, and
 * lets a test push server-originated event frames via {@link push}.
 */
class FakeWS implements WebSocketLike {
  readyState = 1;
  onopen: ((ev: any) => void) | null = null;
  onclose: ((ev: any) => void) | null = null;
  onmessage: ((ev: any) => void) | null = null;
  onerror: ((ev: any) => void) | null = null;

  constructor() {
    queueMicrotask(() => this.onopen?.({}));
  }

  send(data: string): void {
    const frame: StarfishFrame = JSON.parse(data);
    const { id, method, session } = frame.header;
    if (method === "hello") {
      this.push({
        header: {
          id: "welcome_1",
          resource: "client",
          method: "welcome",
          kind: "response",
          replyTo: id,
        },
        payload: {
          status: "ok",
          version: 1,
          clientId: "me",
          resumeToken: "rt_1",
          project: (frame.payload as any)?.project ?? "default",
          heartbeatInterval: 15_000,
          serverTime: 1_000,
        },
      });
    } else if (frame.header.resource === "clock" && method === "sync") {
      this.push({
        header: {
          id: `clock_resp_${id}`,
          resource: "clock",
          method: "sync",
          kind: "response",
          replyTo: id,
        },
        payload: { status: "ok", serverTime: Date.now() },
      });
    } else if (method === "join") {
      this.push({
        header: {
          id: "join_resp_1",
          resource: "session",
          method: "join",
          kind: "response",
          replyTo: id,
          session,
        },
        payload: { status: "ok", clients: [{ id: "me" }] },
      });
    } else if (frame.header.resource === "pool" && method === "enter") {
      // Simulate a declared `auto` policy: ack the enter, then immediately match
      // the client into a server-minted session (§7.9).
      const policy = (frame.payload?.policy as string) ?? "pool-1";
      this.push({
        header: {
          id: "pool_resp_1",
          resource: "pool",
          method: "enter",
          kind: "response",
          replyTo: id,
        },
        payload: { status: "ok", pool: policy, mode: "auto", groupSize: 2 },
      });
      this.push({
        header: { id: "pool_evt_1", resource: "pool", method: "matched", kind: "event" },
        payload: { pool: policy, session: "dt-matched", peers: [{ id: "me" }] },
      });
    }
  }

  push(frame: StarfishFrame): void {
    queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(frame) }));
  }

  close(): void {
    this.readyState = 3;
  }
}

/**
 * FakeWS that records every frame it is sent and acks hello/join/data.subscribe.
 * A resume hello (payload carries `resumeToken`) is answered with `resumed:true`.
 */
class RecordingWS implements WebSocketLike {
  readyState = 1;
  onopen: ((ev: any) => void) | null = null;
  onclose: ((ev: any) => void) | null = null;
  onmessage: ((ev: any) => void) | null = null;
  onerror: ((ev: any) => void) | null = null;
  sent: StarfishFrame[] = [];

  constructor() {
    queueMicrotask(() => this.onopen?.({}));
  }

  send(data: string): void {
    const frame: StarfishFrame = JSON.parse(data);
    this.sent.push(frame);
    const { id, method, session } = frame.header;
    if (method === "hello") {
      const resumed = (frame.payload as any)?.resumeToken !== undefined;
      this.push({
        header: {
          id: "welcome",
          resource: "client",
          method: "welcome",
          kind: "response",
          replyTo: id,
        },
        payload: {
          status: "ok",
          version: 1,
          clientId: "me",
          resumeToken: "rt_1",
          heartbeatInterval: 15_000,
          serverTime: 1_000,
          ...(resumed ? { resumed: true } : {}),
        },
      });
    } else if (method === "join") {
      this.push({
        header: {
          id: "join_resp",
          resource: "session",
          method: "join",
          kind: "response",
          replyTo: id,
          session,
        },
        payload: { status: "ok", clients: [{ id: "me" }] },
      });
    } else if (frame.header.resource === "state" && method === "subscribe") {
      this.push({
        header: {
          id: "sub_resp",
          resource: "state",
          method: "subscribe",
          kind: "response",
          replyTo: id,
        },
        payload: { status: "ok" },
      });
    }
  }

  push(frame: StarfishFrame): void {
    queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(frame) }));
  }

  close(): void {
    this.readyState = 3;
  }
}

describe("StarfishClient state subscription resume (§12.4)", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("replays state subscriptions after a successful resume", async () => {
    vi.useFakeTimers();
    try {
      const sockets: RecordingWS[] = [];
      const client = new StarfishClient({
        server: "ws://test",
        webSocketFactory: () => {
          const ws = new RecordingWS();
          sockets.push(ws);
          return ws;
        },
      });

      await client.connect();
      await client.join("room");
      await client.state.subscribe({ keys: ["score"], prefixes: ["sketch/"] });
      expect(sockets).toHaveLength(1);

      // Drop the connection; the client schedules a reconnect that resumes.
      sockets[0].onclose?.({});
      await vi.advanceTimersByTimeAsync(2_000);

      expect(sockets).toHaveLength(2);
      const resub = sockets[1].sent.find(
        (f) => f.header.resource === "state" && f.header.method === "subscribe",
      );
      expect(resub).toBeDefined();
      expect(resub!.payload).toMatchObject({ scope: "session" });
      expect(resub!.payload?.keys).toEqual(expect.arrayContaining(["score"]));
      expect(resub!.payload?.prefixes).toEqual(expect.arrayContaining(["sketch/"]));
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not replay subscriptions on the initial (non-resumed) welcome", async () => {
    const sockets: RecordingWS[] = [];
    const client = new StarfishClient({
      server: "ws://test",
      webSocketFactory: () => {
        const ws = new RecordingWS();
        sockets.push(ws);
        return ws;
      },
    });

    await client.connect();
    await client.join("room");
    await client.state.subscribe({ keys: ["score"] });

    // Exactly one state/subscribe was sent — the explicit call, no auto-replay.
    const subs = sockets[0].sent.filter(
      (f) => f.header.resource === "state" && f.header.method === "subscribe",
    );
    expect(subs).toHaveLength(1);
  });
});

describe("StarfishClient frame dispatch ordering (M16)", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("updates internal reactive state before firing user handlers", async () => {
    const fake = new FakeWS();
    const client = new StarfishClient({ server: "ws://test", webSocketFactory: () => fake });
    await client.connect();
    await client.join("room");

    // A handler reading clients$ for the dispatched frame must observe the
    // post-update snapshot, i.e. already include the newly-connected peer.
    const seenByHandler: string[][] = [];
    client.onFrame(() => {
      seenByHandler.push(client.clients$.value.map((c) => c.id));
    });

    fake.push({
      header: {
        id: "evt_1",
        resource: "session",
        method: "connected",
        kind: "event",
        session: "room",
      },
      payload: { client: { id: "peer-1" } },
    });
    await new Promise((r) => queueMicrotask(() => r(null)));

    expect(seenByHandler).toHaveLength(1);
    expect(seenByHandler[0]).toContain("peer-1");
    expect(client.clients$.value.map((c) => c.id)).toEqual(["me", "peer-1"]);
  });
});

describe("StarfishClient scheduled delivery (§22.3)", () => {
  beforeEach(() => {
    resetIdCounter();
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("holds topic, direct-message, and broadcast events until execAt", async () => {
    const fake = new FakeWS();
    const client = new StarfishClient({ server: "ws://test", webSocketFactory: () => fake });
    await client.connect();
    await client.join("room");
    await client.clock.sync();

    const topic = vi.fn();
    const message = vi.fn();
    const allEvents = vi.fn();
    client.topics.topic$("lights").subscribe(topic);
    client.messaging.messages$.subscribe(message);
    client.onFrame(allEvents);

    fake.push({
      header: {
        id: "topic_1",
        resource: "topic",
        method: "message",
        kind: "event",
        session: "room",
        topic: "lights",
        execAt: 1_500,
      },
      payload: { cue: "blackout" },
    });
    fake.push({
      header: {
        id: "message_1",
        resource: "message",
        method: "message",
        kind: "event",
        session: "room",
        from: "peer-1",
        execAt: 1_500,
      },
      payload: { cue: "freeze" },
    });
    fake.push({
      header: {
        id: "broadcast_1",
        resource: "session",
        method: "broadcast",
        kind: "event",
        session: "room",
        from: "peer-1",
        execAt: 1_500,
      },
      payload: { cue: "start" },
    });
    await vi.runAllTicks();

    expect(topic).not.toHaveBeenCalled();
    expect(message).not.toHaveBeenCalled();
    expect(allEvents).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(499);
    expect(allEvents).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(topic).toHaveBeenCalledTimes(1);
    expect(message).toHaveBeenCalledTimes(1);
    expect(allEvents).toHaveBeenCalledTimes(3);
    await client.disconnect();
  });

  it("surfaces immediately when unsynced or execAt is already past", async () => {
    const fake = new FakeWS();
    const client = new StarfishClient({ server: "ws://test", webSocketFactory: () => fake });
    await client.connect();
    await client.join("room");

    const received = vi.fn();
    client.messaging.messages$.subscribe(received);
    const message = (id: string, execAt: number): StarfishFrame => ({
      header: {
        id,
        resource: "message",
        method: "message",
        kind: "event",
        session: "room",
        execAt,
      },
    });

    fake.push(message("unsynced", 2_000));
    await vi.runAllTicks();
    expect(received).toHaveBeenCalledTimes(1);

    await client.clock.sync();
    fake.push(message("past", 999));
    await vi.runAllTicks();
    expect(received).toHaveBeenCalledTimes(2);
    await client.disconnect();
  });
});

describe("StarfishClient.joinProject (§7.12)", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("connects, enters the policy, and auto-joins the matched session in one call", async () => {
    let sentProject: string | undefined;
    const fake = new (class extends FakeWS {
      send(data: string): void {
        const frame: StarfishFrame = JSON.parse(data);
        if (frame.header.method === "hello") {
          sentProject = (frame.payload as any)?.project;
        }
        super.send(data);
      }
    })();

    const client = new StarfishClient({ server: "ws://test", webSocketFactory: () => fake });
    const result = await client.joinProject("studio-42", { policy: "duos" });

    // The Project was declared on the (implicit) connect and echoed back.
    expect(sentProject).toBe("studio-42");
    expect(client.project).toBe("studio-42");
    // Landed in the server-minted session, no explicit join call by the caller.
    expect(result.session).toBe("dt-matched");
    expect(client.clients$.value.map((c) => c.id)).toEqual(["me"]);
  });
});

describe("StarfishClient.join presence sync-on-join (§6.5)", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("seeds presence$ from peers on the join response", async () => {
    const fake = new (class extends FakeWS {
      send(data: string): void {
        const frame: StarfishFrame = JSON.parse(data);
        if (frame.header.method === "join") {
          this.push({
            header: {
              id: "join_resp_1",
              resource: "session",
              method: "join",
              kind: "response",
              replyTo: frame.header.id,
              session: frame.header.session,
            },
            payload: {
              status: "ok",
              clients: [{ id: "me" }, { id: "camera", presence: { x: 0.4, y: 0.8 } }],
            },
          });
          return;
        }
        super.send(data);
      }
    })();

    const client = new StarfishClient({ server: "ws://test", webSocketFactory: () => fake });
    await client.connect();
    await client.join("show");

    expect(client.presence$.value.get("camera")).toEqual({ x: 0.4, y: 0.8 });
    expect(client.presence$.value.has("me")).toBe(false);
    const camera = client.clients$.value.find((c) => c.id === "camera");
    expect(camera?.presence).toEqual({ x: 0.4, y: 0.8 });
  });
});
