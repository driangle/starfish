import { describe, it, expect, beforeEach } from "vitest";
import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import { createTestHub, createTestClient, authenticate } from "./test-helpers.js";

function joinSession(
  hub: StarfishServer,
  client: Client & { sent: StarfishFrame[] },
  session: string,
): void {
  hub.handler.dispatch(client, {
    header: {
      id: "join",
      resource: "session",
      method: "join",
      kind: "request",
      session,
    },
    payload: { create: true },
  });
  client.sent.length = 0;
}

describe("state.set handler", () => {
  let hub: StarfishServer;
  let c1: Client & { sent: StarfishFrame[] };
  let c2: Client & { sent: StarfishFrame[] };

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

  it("sets state and returns state.set response", () => {
    hub.handler.dispatch(c1, {
      header: {
        id: "ds1",
        resource: "state",
        method: "set",
        kind: "request",
        session: "room",
      },
      payload: { key: "score", scope: "session", op: "replace", value: 42 },
    });

    const saved = c1.sent.find(
      (f) =>
        f.header.resource === "state" && f.header.method === "set" && f.header.kind === "response",
    )!;
    expect(saved).toBeDefined();
    expect(saved.header.replyTo).toBe("ds1");

    const payload = saved.payload as {
      key: string;
      scope: string;
      value: unknown;
      version: number;
    };
    expect(payload.key).toBe("score");
    expect(payload.scope).toBe("session");
    expect(payload.value).toBe(42);
    expect(payload.version).toBe(1);
  });

  it("broadcasts state.changed for session scope", () => {
    hub.handler.dispatch(c1, {
      header: {
        id: "ds2",
        resource: "state",
        method: "set",
        kind: "request",
        session: "room",
      },
      payload: { key: "score", scope: "session", op: "replace", value: 100 },
    });

    const c2Changed = c2.sent.filter(
      (f) =>
        f.header.resource === "state" && f.header.method === "changed" && f.header.kind === "event",
    );
    expect(c2Changed).toHaveLength(1);

    const changedPayload = c2Changed[0].payload as {
      key: string;
      op: string;
      value: unknown;
      version: number;
      updatedBy: string;
    };
    expect(changedPayload.key).toBe("score");
    expect(changedPayload.op).toBe("replace");
    expect(changedPayload.value).toBe(100);
    expect(changedPayload.version).toBe(1);
    expect(changedPayload.updatedBy).toBe(c1.id);
  });

  it("does not broadcast for self scope", () => {
    hub.handler.dispatch(c1, {
      header: {
        id: "ds3",
        resource: "state",
        method: "set",
        kind: "request",
        session: "room",
      },
      payload: { key: "private", scope: "self", op: "replace", value: "mine" },
    });

    expect(c1.sent).toHaveLength(1);
    expect(c1.sent[0].header.resource).toBe("state");
    expect(c1.sent[0].header.method).toBe("set");
    expect(c1.sent[0].header.kind).toBe("response");

    const c2Changed = c2.sent.filter(
      (f) => f.header.resource === "state" && f.header.method === "changed",
    );
    expect(c2Changed).toHaveLength(0);
  });

  it("returns state.conflict on version mismatch", () => {
    hub.handler.dispatch(c1, {
      header: {
        id: "ds4a",
        resource: "state",
        method: "set",
        kind: "request",
        session: "room",
      },
      payload: { key: "x", scope: "session", op: "replace", value: 1 },
    });
    c1.sent.length = 0;

    hub.handler.dispatch(c1, {
      header: {
        id: "ds4b",
        resource: "state",
        method: "set",
        kind: "request",
        session: "room",
      },
      payload: { key: "x", scope: "session", op: "replace", value: 2, expectedVersion: 0 },
    });

    expect(c1.sent).toHaveLength(1);
    expect(c1.sent[0].header.kind).toBe("response");
    expect((c1.sent[0].payload as any)?.status).toBe("error");
    expect((c1.sent[0].payload as any)?.error?.code).toBe("state.conflict");

    const details = (c1.sent[0].payload as any)?.details as {
      key: string;
      expectedVersion: number;
      actualVersion: number;
      currentValue: unknown;
    };
    expect(details.key).toBe("x");
    expect(details.expectedVersion).toBe(0);
    expect(details.actualVersion).toBe(1);
    expect(details.currentValue).toBe(1);
  });

  it("rejects invalid operation", () => {
    hub.handler.dispatch(c1, {
      header: {
        id: "ds5",
        resource: "state",
        method: "set",
        kind: "request",
        session: "room",
      },
      payload: { key: "x", scope: "session", op: "bad.op", value: 1 },
    });

    expect(c1.sent).toHaveLength(1);
    expect((c1.sent[0].payload as any)?.status).toBe("error");
    expect((c1.sent[0].payload as any)?.error?.code).toBe("state.invalid_op");
  });

  it("rejects payload exceeding size limit", () => {
    const largeValue = "x".repeat(256 * 1024 + 1);
    hub.handler.dispatch(c1, {
      header: {
        id: "ds6",
        resource: "state",
        method: "set",
        kind: "request",
        session: "room",
      },
      payload: { key: "big", scope: "session", op: "replace", value: largeValue },
    });

    expect(c1.sent).toHaveLength(1);
    expect((c1.sent[0].payload as any)?.status).toBe("error");
    expect((c1.sent[0].payload as any)?.error?.code).toBe("payload.too_large");
  });

  it("rejects missing key", () => {
    hub.handler.dispatch(c1, {
      header: {
        id: "ds7",
        resource: "state",
        method: "set",
        kind: "request",
        session: "room",
      },
      payload: { key: "", scope: "session", op: "replace", value: 1 },
    });

    expect(c1.sent).toHaveLength(1);
    expect((c1.sent[0].payload as any)?.status).toBe("error");
    expect((c1.sent[0].payload as any)?.error?.code).toBe("protocol.invalid_frame");
  });

  it("rejects invalid scope", () => {
    hub.handler.dispatch(c1, {
      header: {
        id: "ds8",
        resource: "state",
        method: "set",
        kind: "request",
        session: "room",
      },
      payload: { key: "x", scope: "invalid", op: "replace", value: 1 },
    });

    expect(c1.sent).toHaveLength(1);
    expect((c1.sent[0].payload as any)?.status).toBe("error");
    expect((c1.sent[0].payload as any)?.error?.code).toBe("protocol.invalid_frame");
  });

  it("requires authentication", () => {
    const unauth = createTestClient(hub);
    hub.handler.dispatch(unauth, {
      header: {
        id: "ds9",
        resource: "state",
        method: "set",
        kind: "request",
        session: "room",
      },
      payload: { key: "x", scope: "session", op: "replace", value: 1 },
    });

    expect((unauth.sent[0].payload as any)?.status).toBe("error");
    expect((unauth.sent[0].payload as any)?.error?.code).toBe("auth.required");
  });
});

describe("state.get handler", () => {
  let hub: StarfishServer;
  let c1: Client & { sent: StarfishFrame[] };

  beforeEach(() => {
    hub = createTestHub();
    c1 = createTestClient(hub);
    authenticate(hub, c1);
    joinSession(hub, c1, "room");
  });

  it("returns state.value for existing key", () => {
    hub.handler.dispatch(c1, {
      header: {
        id: "save1",
        resource: "state",
        method: "set",
        kind: "request",
        session: "room",
      },
      payload: { key: "score", scope: "session", op: "replace", value: 42 },
    });
    c1.sent.length = 0;

    hub.handler.dispatch(c1, {
      header: {
        id: "get1",
        resource: "state",
        method: "get",
        kind: "request",
        session: "room",
      },
      payload: { key: "score", scope: "session" },
    });

    expect(c1.sent).toHaveLength(1);
    expect(c1.sent[0].header.resource).toBe("state");
    expect(c1.sent[0].header.method).toBe("get");
    expect(c1.sent[0].header.kind).toBe("response");
    expect(c1.sent[0].header.replyTo).toBe("get1");

    const payload = c1.sent[0].payload as { key: string; value: unknown; version: number };
    expect(payload.key).toBe("score");
    expect(payload.value).toBe(42);
    expect(payload.version).toBe(1);
  });

  it("returns version 0 for missing key", () => {
    hub.handler.dispatch(c1, {
      header: {
        id: "get2",
        resource: "state",
        method: "get",
        kind: "request",
        session: "room",
      },
      payload: { key: "missing", scope: "session" },
    });

    const payload = c1.sent[0].payload as { value: unknown; version: number };
    expect(payload.version).toBe(0);
    expect(payload.value).toBeNull();
  });

  it("rejects invalid scope", () => {
    hub.handler.dispatch(c1, {
      header: {
        id: "get3",
        resource: "state",
        method: "get",
        kind: "request",
        session: "room",
      },
      payload: { key: "x", scope: "bad" },
    });

    expect((c1.sent[0].payload as any)?.status).toBe("error");
    expect((c1.sent[0].payload as any)?.error?.code).toBe("protocol.invalid_frame");
  });

  it("self scope is isolated per client", () => {
    const c2 = createTestClient(hub);
    authenticate(hub, c2);
    joinSession(hub, c2, "room");

    hub.handler.dispatch(c1, {
      header: {
        id: "s1",
        resource: "state",
        method: "set",
        kind: "request",
        session: "room",
      },
      payload: { key: "secret", scope: "self", op: "replace", value: "c1data" },
    });
    c1.sent.length = 0;

    hub.handler.dispatch(c1, {
      header: {
        id: "g1",
        resource: "state",
        method: "get",
        kind: "request",
        session: "room",
      },
      payload: { key: "secret", scope: "self" },
    });
    const c1Payload = c1.sent[0].payload as { value: unknown };
    expect(c1Payload.value).toBe("c1data");

    hub.handler.dispatch(c2, {
      header: {
        id: "g2",
        resource: "state",
        method: "get",
        kind: "request",
        session: "room",
      },
      payload: { key: "secret", scope: "self" },
    });
    const c2Frames = c2.sent.filter(
      (f) =>
        f.header.resource === "state" && f.header.method === "get" && f.header.kind === "response",
    );
    const c2Payload = c2Frames[0].payload as { value: unknown; version: number };
    expect(c2Payload.value).toBeNull();
    expect(c2Payload.version).toBe(0);
  });
});
