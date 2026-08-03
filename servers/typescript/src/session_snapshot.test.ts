import { describe, it, expect, beforeEach } from "vitest";
import type { StarfishFrame } from "./types.js";
import type { Client, ClientInfo } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import { createTestHub, createTestClient, authenticate } from "./test-helpers.js";

type TC = Client & { sent: StarfishFrame[] };

function join(hub: StarfishServer, client: TC, session: string, payload: Record<string, unknown> = {}): StarfishFrame {
  hub.handler.dispatch(client, {
    header: { id: "join", resource: "session", method: "join", kind: "request", session },
    payload: { create: true, ...payload },
  });
  return client.sent[client.sent.length - 1];
}

function setPresence(hub: StarfishServer, client: TC, payload: Record<string, unknown>): void {
  hub.handler.dispatch(client, {
    header: { id: "pr", resource: "presence", method: "set", kind: "request", session: "room1" },
    payload,
  });
}

function save(hub: StarfishServer, client: TC, key: string, scope: string, data: unknown): void {
  hub.handler.dispatch(client, {
    header: { id: "sv", resource: "data", method: "save", kind: "request", session: "room1" },
    payload: { key, scope, op: "replace", data },
  });
}

type SnapshotEntry = { key: string; version: number; data?: unknown };

function snapshotOf(frame: StarfishFrame): SnapshotEntry[] | undefined {
  return (frame.payload as { snapshot?: { data: SnapshotEntry[] } }).snapshot?.data;
}

function clientsOf(frame: StarfishFrame): ClientInfo[] {
  return (frame.payload as { clients: ClientInfo[] }).clients;
}

describe("join snapshot (§6.5)", () => {
  let hub: StarfishServer;
  let a: TC;
  let b: TC;

  beforeEach(() => {
    hub = createTestHub();
    a = createTestClient(hub);
    b = createTestClient(hub);
    authenticate(hub, a);
    authenticate(hub, b);
    join(hub, a, "room1");
    setPresence(hub, a, { x: 0.4, y: 0.8 });
  });

  it("attaches a peer's current presence to its client-list entry", () => {
    const response = join(hub, b, "room1");
    const peerA = clientsOf(response).find((c) => c.id === a.id);
    expect(peerA?.presence).toEqual({ x: 0.4, y: 0.8 });
    // The joining client (no presence yet) omits the field.
    const selfB = clientsOf(response).find((c) => c.id === b.id);
    expect(selfB?.presence).toBeUndefined();
  });

  it("omits the snapshot by default", () => {
    const response = join(hub, b, "room1");
    expect(snapshotOf(response)).toBeUndefined();
  });

  it("returns a values snapshot of session-scoped keys with inline data", () => {
    save(hub, a, "score", "session", { home: 1 });
    const response = join(hub, b, "room1", { snapshot: { data: "values" } });

    const snap = snapshotOf(response)!;
    const score = snap.find((e) => e.key === "score")!;
    expect(score.version).toBe(1);
    expect(score.data).toEqual({ home: 1 });
  });

  it("returns a manifest snapshot of key/version only", () => {
    save(hub, a, "score", "session", { home: 1 });
    const response = join(hub, b, "room1", { snapshot: { data: "manifest" } });

    const snap = snapshotOf(response)!;
    const score = snap.find((e) => e.key === "score")!;
    expect(score.version).toBe(1);
    expect(score).not.toHaveProperty("data");
  });

  it("never includes self-scoped values in the snapshot", () => {
    save(hub, a, "secret", "self", { hidden: true });
    save(hub, a, "shared", "session", { open: true });
    const response = join(hub, b, "room1", { snapshot: { data: "values" } });

    const snap = snapshotOf(response)!;
    expect(snap.map((e) => e.key)).toEqual(["shared"]);
  });
});
