import { describe, it, expect, beforeEach } from "vitest";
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

describe("StarfishClient frame dispatch ordering (M16)", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("updates internal reactive state before firing user handlers", async () => {
    const fake = new FakeWS();
    const client = new StarfishClient({ server: "ws://test", ws: () => fake });
    await client.connect();
    await client.join("room");

    // A handler reading clients$ for the dispatched frame must observe the
    // post-update snapshot, i.e. already include the newly-connected peer.
    const seenByHandler: string[][] = [];
    client.on(() => {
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

    const client = new StarfishClient({ server: "ws://test", ws: () => fake });
    const response = await client.joinProject("studio-42", { policy: "duos" });

    // The Project was declared on the (implicit) connect and echoed back.
    expect(sentProject).toBe("studio-42");
    expect(client.project).toBe("studio-42");
    // Landed in the server-minted session, no explicit join call by the caller.
    expect(response.header.session).toBe("dt-matched");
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

    const client = new StarfishClient({ server: "ws://test", ws: () => fake });
    await client.connect();
    await client.join("show");

    expect(client.presence$.value.get("camera")).toEqual({ x: 0.4, y: 0.8 });
    expect(client.presence$.value.has("me")).toBe(false);
    const camera = client.clients$.value.find((c) => c.id === "camera");
    expect(camera?.presence).toEqual({ x: 0.4, y: 0.8 });
  });
});
