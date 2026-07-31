import { describe, it, expect, beforeEach } from "vitest";
import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import type { AuthRequest, AuthResult, Authenticator } from "./auth.js";
import { createTestHub, createTestClient } from "./test-helpers.js";

type TC = Client & { sent: StarfishFrame[] };

function hello(hub: StarfishServer, client: TC, payload: Record<string, unknown> = {}): void {
  hub.handler.dispatch(client, {
    header: { id: "hello", resource: "client", method: "hello", kind: "request" },
    payload: { versions: [1], ...payload },
  });
}

/** Authenticate a client bound to a specific Project, clearing the welcome. */
function authNs(hub: StarfishServer, client: TC, project?: string): void {
  hello(hub, client, project ? { project } : {});
  client.sent.length = 0;
}

function join(
  hub: StarfishServer,
  client: TC,
  session: string,
  payload: Record<string, unknown> = { create: true },
): StarfishFrame {
  hub.handler.dispatch(client, {
    header: { id: "j", resource: "session", method: "join", kind: "request", session },
    payload,
  });
  return client.sent[client.sent.length - 1];
}

function status(frame: StarfishFrame): string {
  return (frame.payload as { status?: string }).status ?? "";
}

function errorCode(frame: StarfishFrame): string {
  return (frame.payload as { error?: { code?: string } }).error?.code ?? "";
}

describe("multi-client: welcome project", () => {
  let hub: StarfishServer;

  beforeEach(() => {
    hub = createTestHub();
  });

  it("echoes the declared project in the welcome", () => {
    const c = createTestClient(hub);
    hello(hub, c, { project: "studio-42" });
    expect((c.sent[0].payload as { project: string }).project).toBe("studio-42");
    expect(c.project).toBe("studio-42");
  });

  it("defaults to \"default\" when project is omitted", () => {
    const c = createTestClient(hub);
    hello(hub, c);
    expect((c.sent[0].payload as { project: string }).project).toBe("default");
    expect(c.project).toBe("default");
  });
});

describe("multi-client: project isolation", () => {
  let hub: StarfishServer;

  beforeEach(() => {
    hub = createTestHub();
  });

  it("isolates same-named sessions across projects", () => {
    const a = createTestClient(hub);
    authNs(hub, a, "ns-a");
    const b = createTestClient(hub);
    authNs(hub, b, "ns-b");

    const aJoin = join(hub, a, "lobby");
    const bJoin = join(hub, b, "lobby");

    // Each sees only itself — the two "lobby" rooms are distinct.
    expect((aJoin.payload as { clients: unknown[] }).clients).toHaveLength(1);
    expect((bJoin.payload as { clients: unknown[] }).clients).toHaveLength(1);

    // A received no "connected" event for B.
    expect(a.sent.some((f) => f.header.method === "connected")).toBe(false);

    expect(hub.getSession("lobby", "ns-a")).toBeDefined();
    expect(hub.getSession("lobby", "ns-b")).toBeDefined();
    expect(hub.getSession("lobby", "ns-a")).not.toBe(hub.getSession("lobby", "ns-b"));
  });

  it("merges clients that share a project and name", () => {
    const a = createTestClient(hub);
    authNs(hub, a, "ns-a");
    const b = createTestClient(hub);
    authNs(hub, b, "ns-a");

    join(hub, a, "lobby");
    const bJoin = join(hub, b, "lobby");

    expect((bJoin.payload as { clients: unknown[] }).clients).toHaveLength(2);
    expect(a.sent.some((f) => f.header.method === "connected")).toBe(true);
  });
});

describe("multi-client: session instances", () => {
  let hub: StarfishServer;

  beforeEach(() => {
    hub = createTestHub();
  });

  it("treats different instances of the same name as distinct sessions", () => {
    const a = createTestClient(hub);
    authNs(hub, a, "ns-a");
    const b = createTestClient(hub);
    authNs(hub, b, "ns-a");

    const aJoin = join(hub, a, "show", { create: true, instance: "monday" });
    const bJoin = join(hub, b, "show", { create: true, instance: "tuesday" });

    expect((aJoin.payload as { clients: unknown[] }).clients).toHaveLength(1);
    expect((bJoin.payload as { clients: unknown[] }).clients).toHaveLength(1);
    expect(hub.getSession("show", "ns-a", "monday")).not.toBe(
      hub.getSession("show", "ns-a", "tuesday"),
    );
  });

  it("merges clients that share name and instance", () => {
    const a = createTestClient(hub);
    authNs(hub, a, "ns-a");
    const b = createTestClient(hub);
    authNs(hub, b, "ns-a");

    join(hub, a, "show", { create: true, instance: "monday" });
    const bJoin = join(hub, b, "show", { create: true, instance: "monday" });

    expect((bJoin.payload as { clients: unknown[] }).clients).toHaveLength(2);
  });

  it("rejects joining a second instance of the same name on one connection", () => {
    const a = createTestClient(hub);
    authNs(hub, a, "ns-a");

    join(hub, a, "show", { create: true, instance: "monday" });
    a.sent.length = 0;
    const second = join(hub, a, "show", { create: true, instance: "tuesday" });

    expect(status(second)).toBe("error");
    expect(errorCode(second)).toBe("session.ambiguous_instance");
  });

  it("allows re-joining the same name and instance", () => {
    const a = createTestClient(hub);
    authNs(hub, a, "ns-a");

    join(hub, a, "show", { create: true, instance: "monday" });
    a.sent.length = 0;
    const again = join(hub, a, "show", { create: true, instance: "monday" });

    expect(status(again)).toBe("ok");
  });
});

describe("multi-client: pluggable authenticator", () => {
  it("lets the authenticator override the declared project", () => {
    const hub = createTestHub();
    const forced: Authenticator = {
      authenticate(_req: AuthRequest): AuthResult {
        return { ok: true, project: "forced" };
      },
    };
    hub.config.authenticator = forced;

    const c = createTestClient(hub);
    hello(hub, c, { project: "ignored" });

    expect((c.sent[0].payload as { project: string }).project).toBe("forced");
    expect(c.project).toBe("forced");

    join(hub, c, "lobby");
    expect(hub.getSession("lobby", "forced")).toBeDefined();
    expect(hub.getSession("lobby", "ignored")).toBeUndefined();
  });

  it("rejects a client denied its requested project", () => {
    const hub = createTestHub();
    const denier: Authenticator = {
      authenticate(req: AuthRequest): AuthResult {
        if (req.project === "secret") return { ok: false, code: "project.forbidden" };
        return { ok: true, project: req.project };
      },
    };
    hub.config.authenticator = denier;

    const c = createTestClient(hub);
    hello(hub, c, { project: "secret" });

    expect(status(c.sent[0])).toBe("error");
    expect(errorCode(c.sent[0])).toBe("project.forbidden");
    expect(c.authenticated).toBe(false);
  });
});

describe("multi-client: pool isolation", () => {
  let hub: StarfishServer;

  beforeEach(() => {
    hub = createTestHub();
  });

  function enter(client: TC): void {
    hub.handler.dispatch(client, {
      header: { id: "e", resource: "pool", method: "enter", kind: "request" },
      payload: { pool: "lobby", create: true, groupSize: 2 },
    });
  }

  it("does not match members of same-named pools in different projects", () => {
    const a = createTestClient(hub);
    authNs(hub, a, "ns-a");
    const b = createTestClient(hub);
    authNs(hub, b, "ns-b");

    enter(a);
    enter(b);

    // Distinct pools, one member each — no auto match fires.
    expect(a.sent.some((f) => f.header.method === "matched")).toBe(false);
    expect(b.sent.some((f) => f.header.method === "matched")).toBe(false);
    expect(hub.getPool("lobby", "ns-a")).not.toBe(hub.getPool("lobby", "ns-b"));
  });

  it("matches members of the same pool in a shared project", () => {
    const a = createTestClient(hub);
    authNs(hub, a, "ns-a");
    const b = createTestClient(hub);
    authNs(hub, b, "ns-a");

    enter(a);
    enter(b);

    expect(a.sent.some((f) => f.header.method === "matched")).toBe(true);
    expect(b.sent.some((f) => f.header.method === "matched")).toBe(true);
  });
});
