import { describe, it, expect, afterEach } from "vitest";
import { createClient, uniqueSession } from "./setup.js";
import type { StarfishClient, StarfishFrame } from "../src/index.js";

/** Poll `predicate` until it is true or `timeout` elapses. */
async function waitUntil(predicate: () => boolean, timeout = 3000, interval = 50): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new Error("timed out waiting for condition");
}

describe("SDK: topics", () => {
  const clients: StarfishClient[] = [];
  const track = (name?: string) => {
    const c = createClient(name);
    clients.push(c);
    return c;
  };

  afterEach(async () => {
    await Promise.all(clients.map((c) => c.disconnect()));
    clients.length = 0;
  });

  it("subscribe() returns the subscribed topic", async () => {
    const session = uniqueSession();
    const client = track("subscriber");
    await client.connect();
    await client.join(session, { create: true });

    const result = await client.topics.subscribe("lights");

    expect(result).toEqual({ topic: "lights" });
  });

  it("topic$() receives published messages", async () => {
    const session = uniqueSession();

    const subscriber = track("subscriber");
    await subscriber.connect();
    await subscriber.join(session, { create: true });
    await subscriber.topics.subscribe("lights");

    const publisher = track("publisher");
    await publisher.connect();
    await publisher.join(session, { create: true });

    const received = new Promise<StarfishFrame>((resolve) => {
      subscriber.topics.topic$("lights").subscribe(resolve);
    });

    publisher.topics.publish("lights", { cue: "blackout" });

    const message = await received;
    expect(message.header.topic).toBe("lights");
    expect(message.payload).toEqual({ cue: "blackout" });
    expect(message.header.from).toBe(publisher.clientId);
  });

  it("subscribe() with callback receives messages", async () => {
    const session = uniqueSession();

    const subscriber = track("subscriber");
    await subscriber.connect();
    await subscriber.join(session, { create: true });

    const received = new Promise<StarfishFrame>((resolve) => {
      subscriber.topics.subscribe("events", resolve);
    });

    const publisher = track("publisher");
    await publisher.connect();
    await publisher.join(session, { create: true });

    publisher.topics.publish("events", { action: "fire" });

    const message = await received;
    expect(message.payload).toEqual({ action: "fire" });
  });

  it("unsubscribe() stops message delivery", async () => {
    const session = uniqueSession();

    const subscriber = track("subscriber");
    await subscriber.connect();
    await subscriber.join(session, { create: true });
    await subscriber.topics.subscribe("lights");
    await subscriber.topics.unsubscribe("lights");

    const publisher = track("publisher");
    await publisher.connect();
    await publisher.join(session, { create: true });

    const messages: StarfishFrame[] = [];
    subscriber.topics.topic$("lights").subscribe((f) => messages.push(f));

    publisher.topics.publish("lights", { cue: "go" });

    // Wait a bit to confirm no messages arrive
    await new Promise((r) => setTimeout(r, 500));
    expect(messages).toHaveLength(0);
  });

  it("multiple subscribers all receive the message", async () => {
    const session = uniqueSession();

    const sub1 = track("sub1");
    await sub1.connect();
    await sub1.join(session, { create: true });
    await sub1.topics.subscribe("events");

    const sub2 = track("sub2");
    await sub2.connect();
    await sub2.join(session, { create: true });
    await sub2.topics.subscribe("events");

    const publisher = track("publisher");
    await publisher.connect();
    await publisher.join(session, { create: true });

    const p1 = new Promise<StarfishFrame>((resolve) => {
      sub1.topics.topic$("events").subscribe(resolve);
    });
    const p2 = new Promise<StarfishFrame>((resolve) => {
      sub2.topics.topic$("events").subscribe(resolve);
    });

    publisher.topics.publish("events", { action: "go" });

    const [msg1, msg2] = await Promise.all([p1, p2]);
    expect(msg1.payload).toEqual({ action: "go" });
    expect(msg2.payload).toEqual({ action: "go" });
  });

  it("getTopicPeers() reflects the topic.peers subscriber map", async () => {
    const session = uniqueSession();

    const peer1 = track("peer1");
    await peer1.connect();
    await peer1.join(session, { create: true });
    await peer1.topics.subscribe("music");

    // After subscribing, peer1's own id appears in the topic.peers map.
    await waitUntil(() => peer1.topics.getTopicPeers("music").includes(peer1.clientId!));

    const peer2 = track("peer2");
    await peer2.connect();
    await peer2.join(session, { create: true });
    await peer2.topics.subscribe("music");

    // Both subscribers appear once peer2 joins the topic.
    await waitUntil(() => {
      const subs = peer1.topics.getTopicPeers("music");
      return subs.includes(peer1.clientId!) && subs.includes(peer2.clientId!);
    });

    const subscribers = peer1.topics.getTopicPeers("music");
    expect(subscribers).toContain(peer1.clientId);
    expect(subscribers).toContain(peer2.clientId);
  });
});
