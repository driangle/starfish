import { describe, it, expect, beforeEach } from "vitest";
import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import { createTestHub, createTestClient } from "./test-helpers.js";

type TC = Client & { sent: StarfishFrame[] };

function hello(hub: StarfishServer, client: TC, payload: Record<string, unknown> = {}): void {
  hub.handler.dispatch(client, {
    header: { id: "hello", resource: "client", method: "hello", kind: "request" },
    payload: { versions: [1], ...payload },
  });
  client.sent.length = 0;
}

function enter(hub: StarfishServer, client: TC, payload: Record<string, unknown>): StarfishFrame {
  hub.handler.dispatch(client, {
    header: { id: "e", resource: "pool", method: "enter", kind: "request" },
    payload,
  });
  return client.sent[client.sent.length - 1];
}

function join(
  hub: StarfishServer,
  client: TC,
  session: string,
  payload: Record<string, unknown>,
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

describe("policy-based pool entry", () => {
  let hub: StarfishServer;

  beforeEach(() => {
    hub = createTestHub();
    hub.store.create({
      id: "studio-42",
      policies: [
        { name: "duos", mode: "auto", groupSize: 2, default: true },
        { name: "squads", mode: "auto", groupSize: 4 },
      ],
    });
  });

  it("enters the default policy when none is named", () => {
    const c = createTestClient(hub);
    hello(hub, c, { project: "studio-42" });
    const res = enter(hub, c, { attributes: { language: "en" } });
    expect(status(res)).toBe("ok");
    expect((res.payload as { pool: string }).pool).toBe("duos");
    expect((res.payload as { groupSize: number }).groupSize).toBe(2);
  });

  it("enters a named policy", () => {
    const c = createTestClient(hub);
    hello(hub, c, { project: "studio-42" });
    const res = enter(hub, c, { policy: "squads" });
    expect((res.payload as { pool: string }).pool).toBe("squads");
    expect((res.payload as { groupSize: number }).groupSize).toBe(4);
  });

  it("ignores a client-supplied groupSize — the policy owns it", () => {
    const c = createTestClient(hub);
    hello(hub, c, { project: "studio-42" });
    const res = enter(hub, c, { policy: "duos", groupSize: 99 });
    expect((res.payload as { groupSize: number }).groupSize).toBe(2);
  });

  it("matches two clients entering the same auto policy", () => {
    const a = createTestClient(hub);
    hello(hub, a, { project: "studio-42" });
    const b = createTestClient(hub);
    hello(hub, b, { project: "studio-42" });

    enter(hub, a, { policy: "duos" });
    enter(hub, b, { policy: "duos" });

    expect(a.sent.some((f) => f.header.method === "matched")).toBe(true);
    expect(b.sent.some((f) => f.header.method === "matched")).toBe(true);
  });

  it("rejects an unknown policy with pool.policy_not_found", () => {
    const c = createTestClient(hub);
    hello(hub, c, { project: "studio-42" });
    const res = enter(hub, c, { policy: "nope" });
    expect(errorCode(res)).toBe("pool.policy_not_found");
  });

  it("rejects entry with no named/default policy via pool.policy_required", () => {
    hub.store.create({
      id: "no-default",
      policies: [{ name: "solo", mode: "auto", groupSize: 1 }],
    });
    const c = createTestClient(hub);
    hello(hub, c, { project: "no-default" });
    const res = enter(hub, c, {});
    expect(errorCode(res)).toBe("pool.policy_required");
  });

  it("treats an implicit project's policy reference as not found", () => {
    const c = createTestClient(hub);
    hello(hub, c, { project: "unprovisioned" });
    expect(errorCode(enter(hub, c, { policy: "duos" }))).toBe("pool.policy_not_found");
    expect(errorCode(enter(hub, c, {}))).toBe("pool.policy_required");
  });
});

describe("lockdown enforcement", () => {
  let hub: StarfishServer;

  beforeEach(() => {
    hub = createTestHub();
    hub.store.create({
      id: "locked",
      lockdown: true,
      policies: [{ name: "duos", mode: "auto", groupSize: 2, default: true }],
    });
  });

  it("rejects ad-hoc pool creation with project.lockdown", () => {
    const c = createTestClient(hub);
    hello(hub, c, { project: "locked" });
    const res = enter(hub, c, { pool: "adhoc", create: true, groupSize: 2 });
    expect(errorCode(res)).toBe("project.lockdown");
  });

  it("rejects ad-hoc session creation with project.lockdown", () => {
    const c = createTestClient(hub);
    hello(hub, c, { project: "locked" });
    const res = join(hub, c, "room", { create: true });
    expect(errorCode(res)).toBe("project.lockdown");
  });

  it("still allows policy-based entry under lockdown", () => {
    const c = createTestClient(hub);
    hello(hub, c, { project: "locked" });
    expect(status(enter(hub, c, { policy: "duos" }))).toBe("ok");
  });

  it("still allows ad-hoc creation in a non-lockdown declared project", () => {
    hub.store.create({ id: "open", lockdown: false });
    const c = createTestClient(hub);
    hello(hub, c, { project: "open" });
    expect(status(enter(hub, c, { pool: "adhoc", create: true, groupSize: 2 }))).toBe("ok");
  });
});

describe("credential → project binding", () => {
  let hub: StarfishServer;

  beforeEach(() => {
    hub = createTestHub();
    hub.store.create({
      id: "studio-42",
      keys: [{ type: "shared-secret", secret: "s3cr3t" }],
    });
  });

  it("binds the connection to the project the credential maps to", () => {
    const c = createTestClient(hub);
    hello(hub, c, { auth: { type: "shared-secret", secret: "s3cr3t" } });
    expect(c.project).toBe("studio-42");
    expect(c.projectConfig?.id).toBe("studio-42");
  });

  it("overrides a matching declared project", () => {
    const c = createTestClient(hub) as TC;
    hub.handler.dispatch(c, {
      header: { id: "hello", resource: "client", method: "hello", kind: "request" },
      payload: {
        versions: [1],
        project: "studio-42",
        auth: { type: "shared-secret", secret: "s3cr3t" },
      },
    });
    expect(c.project).toBe("studio-42");
  });

  it("rejects a mismatched declared project with project.forbidden", () => {
    const c = createTestClient(hub) as TC;
    hub.handler.dispatch(c, {
      header: { id: "hello", resource: "client", method: "hello", kind: "request" },
      payload: {
        versions: [1],
        project: "other",
        auth: { type: "shared-secret", secret: "s3cr3t" },
      },
    });
    expect(errorCode(c.sent[0])).toBe("project.forbidden");
    expect(c.authenticated).toBe(false);
  });
});
