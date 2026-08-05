import { describe, it, expect, afterEach } from "vitest";
import { StarfishTestClient } from "./helpers/client.js";
import {
  subscribeFrame,
  publishFrame,
  presenceFrame,
  stateSetFrame,
  stateGetFrame,
} from "./helpers/frames.js";
import { uniqueSession, SHORT_TIMEOUT } from "./helpers/setup.js";
import type { StarfishFrame } from "./helpers/types.js";

// A state/get always draws a response, so awaiting it guarantees (by
// same-connection ordering) that a prior fire-and-forget frame on this
// connection was processed server-side before another connection proceeds.
async function barrier(client: StarfishTestClient, session: string): Promise<void> {
  const get = stateGetFrame(session, "__barrier__", "session");
  await client.send(get);
  await client.waitForReply(get.header.id);
}

async function subscribe(
  client: StarfishTestClient,
  session: string,
  topic: string,
): Promise<void> {
  const sub = subscribeFrame(session, topic);
  await client.send(sub);
  await client.waitForReply(sub.header.id);
}

describe("retained topics and join snapshot", () => {
  const clients: StarfishTestClient[] = [];
  const track = async () => {
    const c = await StarfishTestClient.connect();
    clients.push(c);
    return c;
  };

  afterEach(async () => {
    await Promise.all(clients.map((c) => c.close()));
    clients.length = 0;
  });

  // --- Retained topics (§8.4) ---

  it("delivers a retained value to a late subscriber with header.retained", async () => {
    const session = uniqueSession();

    const pub = await track();
    await pub.hello({ name: "pub" });
    await pub.join(session);
    await pub.send(publishFrame(session, "lights", { cue: "blackout" }, { retain: true }));
    await barrier(pub, session);

    const sub = await track();
    await sub.hello({ name: "sub" });
    await sub.join(session);
    await subscribe(sub, session, "lights");

    const msg = await sub.waitForType("topic.message");
    expect(msg.header.retained).toBe(true);
    expect(msg.header.from).toBe(pub.clientId);
    expect(msg.payload).toEqual({ cue: "blackout" });
  });

  it("clears the retained value on a retain publish with a null payload", async () => {
    const session = uniqueSession();

    const pub = await track();
    await pub.hello({ name: "pub" });
    await pub.join(session);
    await pub.send(publishFrame(session, "lights", { cue: "blackout" }, { retain: true }));
    await pub.send(publishFrame(session, "lights", null, { retain: true })); // clear
    await barrier(pub, session);

    const sub = await track();
    await sub.hello({ name: "sub" });
    await sub.join(session);
    await subscribe(sub, session, "lights");

    // No retained message arrives after the subscribe response.
    await expect(sub.waitForType("topic.message", SHORT_TIMEOUT)).rejects.toThrow();
  });

  it("does not cache a non-retained publish", async () => {
    const session = uniqueSession();

    const pub = await track();
    await pub.hello({ name: "pub" });
    await pub.join(session);
    await pub.send(publishFrame(session, "lights", { cue: "live" }));
    await barrier(pub, session);

    const sub = await track();
    await sub.hello({ name: "sub" });
    await sub.join(session);
    await subscribe(sub, session, "lights");

    await expect(sub.waitForType("topic.message", SHORT_TIMEOUT)).rejects.toThrow();
  });

  // --- Join snapshot (§6.5) ---

  it("includes peers' current presence in the join response", async () => {
    const session = uniqueSession();

    const a = await track();
    await a.hello({ name: "a" });
    await a.join(session);
    await a.send(presenceFrame(session, { x: 0.4, y: 0.8 }));
    await barrier(a, session);

    const b = await track();
    await b.hello({ name: "b" });
    const joinResp = await b.join(session);

    const list = (joinResp.payload as { clients: Array<Record<string, unknown>> }).clients;
    const peerA = list.find((c) => c.id === a.clientId);
    expect(peerA?.presence).toEqual({ x: 0.4, y: 0.8 });
    const selfB = list.find((c) => c.id === b.clientId);
    expect(selfB?.presence).toBeUndefined();
  });

  it("returns a values snapshot of session-scoped keys with inline data", async () => {
    const session = uniqueSession();

    const a = await track();
    await a.hello({ name: "a" });
    await a.join(session);
    const set = stateSetFrame(session, "score", {
      scope: "session",
      op: "replace",
      value: { home: 1 },
    });
    await a.send(set);
    await a.waitForReply(set.header.id);

    const b = await track();
    await b.hello({ name: "b" });
    const joinResp = await b.join(session, { snapshot: { state: "values" } });

    const entries = snapshotEntries(joinResp);
    const score = entries.find((e) => e.key === "score")!;
    expect(score.version).toBe(1);
    expect(score.value).toEqual({ home: 1 });
  });

  it("returns a manifest snapshot of key/version only", async () => {
    const session = uniqueSession();

    const a = await track();
    await a.hello({ name: "a" });
    await a.join(session);
    const set = stateSetFrame(session, "score", {
      scope: "session",
      op: "replace",
      value: { home: 1 },
    });
    await a.send(set);
    await a.waitForReply(set.header.id);

    const b = await track();
    await b.hello({ name: "b" });
    const joinResp = await b.join(session, { snapshot: { state: "manifest" } });

    const score = snapshotEntries(joinResp).find((e) => e.key === "score")!;
    expect(score.version).toBe(1);
    expect(score.value).toBeUndefined();
  });

  it("excludes self-scoped values from the snapshot", async () => {
    const session = uniqueSession();

    const a = await track();
    await a.hello({ name: "a" });
    await a.join(session);
    const secret = stateSetFrame(session, "secret", {
      scope: "self",
      op: "replace",
      value: { hidden: true },
    });
    await a.send(secret);
    await a.waitForReply(secret.header.id);
    const shared = stateSetFrame(session, "shared", {
      scope: "session",
      op: "replace",
      value: { open: true },
    });
    await a.send(shared);
    await a.waitForReply(shared.header.id);

    const b = await track();
    await b.hello({ name: "b" });
    const joinResp = await b.join(session, { snapshot: { state: "values" } });

    const keys = snapshotEntries(joinResp).map((e) => e.key);
    expect(keys).toEqual(["shared"]);
  });

  it("advertises welcome.topics.retain", async () => {
    const client = await track();
    const welcome = await client.hello();
    const topics = (welcome.payload as { topics?: { retain?: boolean } }).topics;
    expect(topics?.retain).toBe(true);
  });
});

type SnapshotEntry = { key: string; version: number; value?: unknown };

function snapshotEntries(joinResp: StarfishFrame): SnapshotEntry[] {
  const snapshot = (joinResp.payload as { snapshot?: { state: SnapshotEntry[] } }).snapshot;
  expect(snapshot).toBeDefined();
  return snapshot!.state;
}
