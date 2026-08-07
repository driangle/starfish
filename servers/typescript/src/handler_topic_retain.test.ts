import { describe, it, expect, beforeEach } from "vitest";
import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import { createTestHub, createTestClient, authenticate } from "./test-helpers.js";

type TC = Client & { sent: StarfishFrame[] };

function join(hub: StarfishServer, client: TC, session: string): void {
  hub.handler.dispatch(client, {
    header: { id: "join", resource: "session", method: "join", kind: "request", session },
    payload: { create: true },
  });
  client.sent.length = 0;
}

function publish(
  hub: StarfishServer,
  client: TC,
  topic: string,
  payload: Record<string, unknown> | null,
  retain: boolean,
): void {
  hub.handler.dispatch(client, {
    header: {
      id: "p",
      resource: "topic",
      method: "publish",
      kind: "request",
      session: "room1",
      topic,
      retain,
    },
    payload: payload ?? undefined,
  });
}

function subscribe(hub: StarfishServer, client: TC, topic: string): void {
  hub.handler.dispatch(client, {
    header: {
      id: "s",
      resource: "topic",
      method: "subscribe",
      kind: "request",
      session: "room1",
      topic,
    },
  });
}

function messagesOf(client: TC): StarfishFrame[] {
  return client.sent.filter((f) => f.header.resource === "topic" && f.header.method === "message");
}

describe("retained topics (§8.4)", () => {
  let hub: StarfishServer;
  let pub: TC;
  let sub: TC;

  beforeEach(() => {
    hub = createTestHub();
    pub = createTestClient(hub);
    sub = createTestClient(hub);
    authenticate(hub, pub);
    authenticate(hub, sub);
    join(hub, pub, "room1");
    join(hub, sub, "room1");
  });

  it("delivers the retained value to a later subscriber with retained: true and the original from", () => {
    publish(hub, pub, "lights", { cue: "blackout" }, true);
    subscribe(hub, sub, "lights");

    const messages = messagesOf(sub);
    expect(messages).toHaveLength(1);
    expect(messages[0].header.retained).toBe(true);
    expect(messages[0].header.from).toBe(pub.id);
    expect(messages[0].header.topic).toBe("lights");
    expect(messages[0].payload).toEqual({ cue: "blackout" });
  });

  it("fans a retained publish out to current subscribers as a live message (no retained flag)", () => {
    subscribe(hub, sub, "lights");
    sub.sent.length = 0;

    publish(hub, pub, "lights", { cue: "on" }, true);

    const messages = messagesOf(sub);
    expect(messages).toHaveLength(1);
    expect(messages[0].header.retained).toBeUndefined();
    expect(messages[0].payload).toEqual({ cue: "on" });
  });

  it("replaces the retained value on each retained publish", () => {
    publish(hub, pub, "lights", { cue: "first" }, true);
    publish(hub, pub, "lights", { cue: "second" }, true);
    subscribe(hub, sub, "lights");

    const messages = messagesOf(sub);
    expect(messages).toHaveLength(1);
    expect(messages[0].payload).toEqual({ cue: "second" });
  });

  it("clears the retained value on a retain publish with a null payload", () => {
    publish(hub, pub, "lights", { cue: "blackout" }, true);
    publish(hub, pub, "lights", null, true);
    subscribe(hub, sub, "lights");

    expect(messagesOf(sub)).toHaveLength(0);
  });

  it("does not cache a non-retained publish", () => {
    publish(hub, pub, "lights", { cue: "live" }, false);
    subscribe(hub, sub, "lights");

    expect(messagesOf(sub)).toHaveLength(0);
  });
});
