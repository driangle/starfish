import { describe, it, expect, beforeEach } from "vitest";
import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import { createTestHub, createTestClient, authenticate } from "./test-helpers.js";

type TestClient = Client & { sent: StarfishFrame[] };

function joinSession(hub: StarfishServer, client: TestClient, session: string): void {
  hub.handler.dispatch(client, {
    header: { id: "join", resource: "session", method: "join", kind: "request", session },
    payload: { create: true },
  });
  client.sent.length = 0;
}

function subscribeState(
  hub: StarfishServer,
  client: TestClient,
  payload: { keys?: string[]; prefixes?: string[] },
): void {
  hub.handler.dispatch(client, {
    header: { id: "sub", resource: "state", method: "subscribe", kind: "request", session: "room" },
    payload: { scope: "session", ...payload },
  });
}

function unsubscribeState(
  hub: StarfishServer,
  client: TestClient,
  payload: { keys?: string[]; prefixes?: string[] } = {},
): void {
  hub.handler.dispatch(client, {
    header: {
      id: "unsub",
      resource: "state",
      method: "unsubscribe",
      kind: "request",
      session: "room",
    },
    payload: { scope: "session", ...payload },
  });
}

function setState(hub: StarfishServer, client: TestClient, key: string, scope = "session"): void {
  hub.handler.dispatch(client, {
    header: {
      id: `set-${key}`,
      resource: "state",
      method: "set",
      kind: "request",
      session: "room",
    },
    payload: { key, scope, op: "replace", value: 1 },
  });
}

function changedKeys(client: TestClient): string[] {
  return client.sent
    .filter((f) => f.header.resource === "state" && f.header.method === "changed")
    .map((f) => (f.payload as { key: string }).key);
}

describe("state subscribe/unsubscribe filtering (§12.4)", () => {
  let hub: StarfishServer;
  let c1: TestClient;
  let c2: TestClient;

  beforeEach(() => {
    hub = createTestHub();
    c1 = createTestClient(hub);
    authenticate(hub, c1);
    c2 = createTestClient(hub);
    authenticate(hub, c2);
    joinSession(hub, c1, "room");
    joinSession(hub, c2, "room");
    c1.sent.length = 0;
    c2.sent.length = 0;
  });

  it("rejects a subscribe naming neither keys nor prefixes", () => {
    subscribeState(hub, c2, {});
    const err = c2.sent.find((f) => (f.payload as any)?.status === "error")!;
    expect(err).toBeDefined();
    expect((err.payload as any).error.code).toBe("state.invalid_subscription");
  });

  it("acks a valid subscribe with status ok", () => {
    subscribeState(hub, c2, { keys: ["score"] });
    const ack = c2.sent.find(
      (f) => f.header.method === "subscribe" && f.header.kind === "response",
    )!;
    expect(ack).toBeDefined();
    expect((ack.payload as any).status).toBe("ok");
  });

  it("delivers only exact-key matches to a subscribed client", () => {
    subscribeState(hub, c2, { keys: ["score"] });
    c2.sent.length = 0;

    setState(hub, c1, "score");
    setState(hub, c1, "health");

    expect(changedKeys(c2)).toEqual(["score"]);
  });

  it("delivers prefix matches but not non-matching keys", () => {
    subscribeState(hub, c2, { prefixes: ["sketch/"] });
    c2.sent.length = 0;

    setState(hub, c1, "sketch/1");
    setState(hub, c1, "board");

    expect(changedKeys(c2)).toEqual(["sketch/1"]);
  });

  it("unions keys across repeated subscribes (additive)", () => {
    subscribeState(hub, c2, { keys: ["score"] });
    subscribeState(hub, c2, { keys: ["health"] });
    c2.sent.length = 0;

    setState(hub, c1, "score");
    setState(hub, c1, "health");
    setState(hub, c1, "mana");

    expect(changedKeys(c2)).toEqual(["score", "health"]);
  });

  it("delivers every change to a client with no subscription (firehose)", () => {
    setState(hub, c1, "a");
    setState(hub, c1, "b");

    expect(changedKeys(c2)).toEqual(["a", "b"]);
  });

  it("unsubscribe(keys) removes only those keys", () => {
    subscribeState(hub, c2, { keys: ["score", "health"] });
    unsubscribeState(hub, c2, { keys: ["score"] });
    c2.sent.length = 0;

    setState(hub, c1, "score");
    setState(hub, c1, "health");

    expect(changedKeys(c2)).toEqual(["health"]);
  });

  it("unsubscribe with no keys/prefixes clears all (back to firehose)", () => {
    subscribeState(hub, c2, { keys: ["score"], prefixes: ["sketch/"] });
    unsubscribeState(hub, c2);
    c2.sent.length = 0;

    setState(hub, c1, "anything");

    expect(changedKeys(c2)).toEqual(["anything"]);
  });

  it("never fans out self-scoped sets, even to a firehose client", () => {
    setState(hub, c1, "secret", "self");
    expect(changedKeys(c2)).toEqual([]);
  });

  it("clears subscriptions when the client leaves the session", () => {
    subscribeState(hub, c2, { keys: ["score"] });
    hub.handler.dispatch(c2, {
      header: {
        id: "leave",
        resource: "session",
        method: "leave",
        kind: "request",
        session: "room",
      },
    });
    // Rejoin: a fresh membership has no subscription, so it gets the firehose.
    joinSession(hub, c2, "room");
    c2.sent.length = 0;

    setState(hub, c1, "score");
    setState(hub, c1, "health");

    expect(changedKeys(c2)).toEqual(["score", "health"]);
  });
});
