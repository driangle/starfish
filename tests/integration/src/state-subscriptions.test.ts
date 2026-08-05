import { describe, it, expect, afterEach } from "vitest";
import { StarfishTestClient } from "./helpers/client.js";
import { stateSetFrame } from "./helpers/frames.js";
import { stateSubscribeFrame, stateUnsubscribeFrame } from "./helpers/state-subscription-frames.js";
import { uniqueSession, SHORT_TIMEOUT } from "./helpers/setup.js";

describe("shared state per-key subscriptions", () => {
  const clients: StarfishTestClient[] = [];
  const track = async () => {
    const client = await StarfishTestClient.connect();
    clients.push(client);
    return client;
  };

  afterEach(async () => {
    await Promise.all(clients.map((client) => client.close()));
    clients.length = 0;
  });

  const set = async (writer: StarfishTestClient, session: string, key: string, value: unknown) => {
    const frame = stateSetFrame(session, key, { scope: "session", op: "replace", value });
    await writer.send(frame);
    await writer.waitForReply(frame.header.id);
  };

  const changed = (client: StarfishTestClient, key: string, timeout?: number) =>
    client.waitFor(
      (frame) =>
        frame.header.resource === "state" &&
        frame.header.method === "changed" &&
        frame.payload?.key === key,
      timeout,
    );

  const setup = async () => {
    const session = uniqueSession();
    const writer = await track();
    await writer.hello({ name: "writer" });
    await writer.join(session);
    const observer = await track();
    await observer.hello({ name: "observer" });
    await observer.join(session);
    await writer.drain(100);
    await observer.drain(100);
    return { session, writer, observer };
  };

  it("delivers the default session-scoped firehose without a subscription", async () => {
    const { session, writer, observer } = await setup();
    await set(writer, session, "score", 1);
    await set(writer, session, "sketch/a", "line");
    expect((await changed(observer, "score")).payload?.value).toBe(1);
    expect((await changed(observer, "sketch/a")).payload?.value).toBe("line");
  });

  it("delivers only exact-key matches once subscribed", async () => {
    const { session, writer, observer } = await setup();
    const subscribe = stateSubscribeFrame(session, { keys: ["score"] });
    await observer.send(subscribe);
    await observer.waitForReply(subscribe.header.id);
    await set(writer, session, "score", 2);
    await set(writer, session, "health", 100);
    expect((await changed(observer, "score")).payload?.value).toBe(2);
    await expect(changed(observer, "health", SHORT_TIMEOUT)).rejects.toThrow();
  });

  it("delivers prefix matches and filters non-matching keys", async () => {
    const { session, writer, observer } = await setup();
    const subscribe = stateSubscribeFrame(session, { prefixes: ["sketch/"] });
    await observer.send(subscribe);
    await observer.waitForReply(subscribe.header.id);
    await set(writer, session, "sketch/a", "line");
    await set(writer, session, "score", 3);
    expect((await changed(observer, "sketch/a")).payload?.value).toBe("line");
    await expect(changed(observer, "score", SHORT_TIMEOUT)).rejects.toThrow();
  });

  it("supports specific unsubscribe and unsubscribe-all restores the firehose", async () => {
    const { session, writer, observer } = await setup();
    const subscribe = stateSubscribeFrame(session, { keys: ["score", "health"] });
    await observer.send(subscribe);
    await observer.waitForReply(subscribe.header.id);
    const unsubscribeScore = stateUnsubscribeFrame(session, { keys: ["score"] });
    await observer.send(unsubscribeScore);
    await observer.waitForReply(unsubscribeScore.header.id);
    await set(writer, session, "score", 4);
    await set(writer, session, "health", 99);
    expect((await changed(observer, "health")).payload?.value).toBe(99);
    await expect(changed(observer, "score", SHORT_TIMEOUT)).rejects.toThrow();

    const unsubscribeAll = stateUnsubscribeFrame(session);
    await observer.send(unsubscribeAll);
    await observer.waitForReply(unsubscribeAll.header.id);
    await set(writer, session, "unrelated", true);
    expect((await changed(observer, "unrelated")).payload?.value).toBe(true);
  });

  it("rejects an empty subscribe with state.invalid_subscription", async () => {
    const { session, observer } = await setup();
    const subscribe = stateSubscribeFrame(session);
    await observer.send(subscribe);
    const response = await observer.waitForReply(subscribe.header.id);
    expect(response.payload?.status).toBe("error");
    expect(response.payload?.error?.code).toBe("state.invalid_subscription");
  });

  it("requires subscriptions to be replayed after reconnect", async () => {
    const { session, writer, observer } = await setup();
    const subscribe = stateSubscribeFrame(session, { keys: ["score"] });
    await observer.send(subscribe);
    await observer.waitForReply(subscribe.header.id);
    await observer.close();

    const reconnected = await track();
    await reconnected.hello({ name: "observer-reconnected" });
    await reconnected.join(session);
    await reconnected.drain(100);
    await set(writer, session, "health", 98);
    expect((await changed(reconnected, "health")).payload?.value).toBe(98);

    const replay = stateSubscribeFrame(session, { keys: ["score"] });
    await reconnected.send(replay);
    await reconnected.waitForReply(replay.header.id);
    await set(writer, session, "health", 97);
    await set(writer, session, "score", 5);
    expect((await changed(reconnected, "score")).payload?.value).toBe(5);
    await expect(changed(reconnected, "health", SHORT_TIMEOUT)).rejects.toThrow();
  });
});
