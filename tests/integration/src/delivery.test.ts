import { describe, it, expect, afterEach } from "vitest";
import { StarfishTestClient } from "./helpers/client.js";
import { subscribeFrame, publishFrame, ackFrame } from "./helpers/frames.js";
import { uniqueSession, SHORT_TIMEOUT } from "./helpers/setup.js";

// Protocol-level coverage for delivery options (spec §5). Most options are
// hints the server SHOULD honor on a best-effort basis, so these tests assert
// the behavior that is actually observable over a WebSocket client: acks route
// back to the sender, unknown/optional hints never break delivery, and expired
// or offline-targeted messages are not replayed.
describe("delivery options", () => {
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

  it("requireAck on publish yields an ack routed back to the publisher", async () => {
    const { session, subscriber, publisher } = await subscriberAndPublisher("cues");

    const pub = publishFrame(session, "cues", { cue: "go" }, { delivery: { requireAck: true } });
    await publisher.send(pub);

    // The subscriber receives the message tagged with the publisher as sender.
    const delivered = await subscriber.waitForType("topic.message");
    expect(delivered.header.from).toBe(publisher.clientId);

    // Acks are recipient-driven: the subscriber sends an ack addressed back to
    // the publisher via the delivered `from`. Servers differ on whether the
    // delivered frame reuses the publish id, so we route by `from` and match on
    // the ack resource rather than asserting a specific replyTo value.
    await subscriber.send(ackFrame(session, delivered.header.from!, delivered.header.id));

    const ack = await publisher.waitFor(
      (f) => f.header.resource === "ack" && f.header.from === subscriber.clientId,
    );
    expect(`${ack.header.resource}.${ack.header.method}`).toBe("ack.ack");
    expect((ack.payload as any)?.status).toBe("ok");
    expect((ack.payload as any)?.received).toBe(true);
  });

  it("preferTransport: ws delivers the message over the WebSocket connection", async () => {
    const { session, subscriber, publisher } = await subscriberAndPublisher("lights");

    const pub = publishFrame(
      session,
      "lights",
      { cue: "blackout" },
      { delivery: { preferTransport: "ws" } },
    );
    await publisher.send(pub);

    // WebSocket is the only transport these clients negotiate, so a ws
    // preference must still deliver over this connection unchanged.
    const message = await subscriber.waitForType("topic.message");
    expect(message.header.topic).toBe("lights");
    expect(message.header.from).toBe(publisher.clientId);
    expect(message.payload).toEqual({ cue: "blackout" });
  });

  it("short-ttl message published while a subscriber is offline is not replayed on reconnect", async () => {
    const session = uniqueSession();

    // A subscriber joins and subscribes, then goes offline.
    const first = await track();
    await first.hello({ name: "subscriber" });
    await first.join(session);
    const sub = subscribeFrame(session, "cues");
    await first.send(sub);
    await first.waitForReply(sub.header.id);

    // A publisher stays connected so the session survives the disconnect.
    const publisher = await track();
    await publisher.hello({ name: "publisher" });
    await publisher.join(session);
    await first.waitForType("session.connected");

    await first.close();

    // Publish with a 1ms ttl while there is no live subscriber.
    const pub = publishFrame(session, "cues", { cue: "stale" }, { ttl: 1 });
    await publisher.send(pub);

    // Reconnect as a new client and resubscribe to the same topic.
    const second = await track();
    await second.hello({ name: "subscriber-again" });
    await second.join(session);
    const resub = subscribeFrame(session, "cues");
    await second.send(resub);
    await second.waitForReply(resub.header.id);

    // Topics deliver only to live subscribers, so the expired message must not
    // surface for the reconnected client.
    await expect(second.waitForType("topic.message", SHORT_TIMEOUT)).rejects.toThrow();
  });

  it("priority hint is accepted and does not affect delivery", async () => {
    const { session, subscriber, publisher } = await subscriberAndPublisher("events");

    const pub = publishFrame(session, "events", { action: "fire" }, { priority: "high" });
    await publisher.send(pub);

    const message = await subscriber.waitForType("topic.message");
    expect(message.payload).toEqual({ action: "fire" });

    // Supplying a priority hint must not produce an error for the publisher.
    await expect(publisher.waitForError(SHORT_TIMEOUT)).rejects.toThrow();
  });

  it("unknown delivery and priority values are accepted as hints without error", async () => {
    const { session, subscriber, publisher } = await subscriberAndPublisher("misc");

    // Values outside the documented enums are still correctly typed
    // (strings/number), so the frame parses; only the values are unknown. The
    // server should treat them as best-effort hints, not reject them.
    const pub = publishFrame(
      session,
      "misc",
      { ok: true },
      {
        delivery: {
          reliability: "banana" as any,
          ordering: "sideways" as any,
          preferTransport: "telepathy" as any,
        },
        priority: "ultra" as any,
      },
    );
    await publisher.send(pub);

    const message = await subscriber.waitForType("topic.message");
    expect(message.payload).toEqual({ ok: true });
    await expect(publisher.waitForError(SHORT_TIMEOUT)).rejects.toThrow();
  });
});
