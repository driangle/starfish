import { describe, it, expect, afterEach } from "vitest";
import { StarfishTestClient } from "./helpers/client.js";
import { subscribeFrame, publishFrame, broadcastFrame, clockSyncFrame } from "./helpers/frames.js";
import { uniqueSession } from "./helpers/setup.js";

// Server-side coverage for scheduled delivery / timed cues (spec §22.3). The
// simultaneity that `execAt` provides is a *receiver* concern (each client
// holds the payload until its synced `clock.now() >= execAt`); the server's
// only job is to (a) answer clock/sync so clients can build a synced clock and
// (b) forward `execAt` frames IMMEDIATELY, preserving `execAt`, without
// buffering until the deadline. Server-side buffering would re-introduce the
// per-client network skew `execAt` exists to remove.
//
// These raw-WebSocket tests assert exactly that server contract. Receiver-side
// scheduling (hold-until-execAt, cross-client simultaneity, fire-on-arrival
// degradation) needs the SDK's Clock/ScheduledDelivery and is covered by
// sdks/typescript/integration/scheduled-delivery.test.ts. Because `Date.now()`
// on the test host is a close proxy for the server clock, we use it to build
// `execAt` values here.
describe("scheduled delivery (§22.3)", () => {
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

  // A subscriber joined to `topic` plus a publisher, both in a fresh session.
  const subscriberAndPublisher = async (topic: string) => {
    const session = uniqueSession();

    const subscriber = await track();
    await subscriber.hello({ name: "subscriber" });
    await subscriber.join(session);
    const sub = subscribeFrame(session, topic);
    await subscriber.send(sub);
    await subscriber.waitForReply(sub.header.id);

    const publisher = await track();
    await publisher.hello({ name: "publisher" });
    await publisher.join(session);
    // The subscriber sees the publisher join before we publish.
    await subscriber.waitForType("session.connected");

    return { session, subscriber, publisher };
  };

  // How far into the future a "scheduled" cue is timed. Large enough that a
  // buffering server would obviously fail the "delivered well before execAt"
  // assertion, but never actually reached within a test.
  const FAR_LEAD_MS = 60_000;

  it("answers clock/sync with a server time", async () => {
    const client = await track();
    await client.hello({ name: "clock" });

    const req = clockSyncFrame();
    await client.send(req);
    const reply = await client.waitForReply(req.header.id);

    expect(`${reply.header.resource}.${reply.header.method}`).toBe("clock.sync");
    expect((reply.payload as any)?.status).toBe("ok");
    expect(typeof (reply.payload as any)?.serverTime).toBe("number");
  });

  it("forwards a future-execAt topic publish immediately, preserving execAt", async () => {
    const { session, subscriber, publisher } = await subscriberAndPublisher("cues");

    const execAt = Date.now() + FAR_LEAD_MS;
    const pub = publishFrame(session, "cues", { cue: "go" }, { execAt });
    await publisher.send(pub);

    // The message must arrive promptly — the server does not hold it until
    // execAt. Delivered well before execAt confirms receiver-side scheduling.
    const delivered = await subscriber.waitForType("topic.message");
    expect(Date.now()).toBeLessThan(execAt - FAR_LEAD_MS / 2);
    expect(delivered.header.execAt).toBe(execAt);
    expect(delivered.header.from).toBe(publisher.clientId);
    expect(delivered.payload).toEqual({ cue: "go" });
  });

  it("forwards a future-execAt broadcast immediately, preserving execAt", async () => {
    const session = uniqueSession();

    const receiver = await track();
    await receiver.hello({ name: "receiver" });
    await receiver.join(session);

    const broadcaster = await track();
    await broadcaster.hello({ name: "broadcaster" });
    await broadcaster.join(session);
    await receiver.waitForType("session.connected");

    const execAt = Date.now() + FAR_LEAD_MS;
    await broadcaster.send(broadcastFrame(session, { cue: "start" }, { execAt }));

    const delivered = await receiver.waitForType("session.broadcast");
    expect(Date.now()).toBeLessThan(execAt - FAR_LEAD_MS / 2);
    expect(delivered.header.execAt).toBe(execAt);
    expect(delivered.header.from).toBe(broadcaster.clientId);
    expect(delivered.payload).toEqual({ cue: "start" });
  });

  it("forwards a past-execAt topic publish (fire-on-arrival), preserving execAt", async () => {
    const { session, subscriber, publisher } = await subscriberAndPublisher("late");

    // An execAt already in the past must still be delivered — the receiver
    // fires it on arrival. The server does not drop or reject it.
    const execAt = Date.now() - 1000;
    const pub = publishFrame(session, "late", { cue: "now" }, { execAt });
    await publisher.send(pub);

    const delivered = await subscriber.waitForType("topic.message");
    expect(delivered.header.execAt).toBe(execAt);
    expect(delivered.payload).toEqual({ cue: "now" });
  });
});
