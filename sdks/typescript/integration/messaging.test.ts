import { describe, it, expect, afterEach } from "vitest";
import { createClient, uniqueSession } from "./setup.js";
import type { StarfishClient, StarfishFrame } from "../src/index.js";

describe("SDK: messaging", () => {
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

  it("send() delivers a direct message to the target", async () => {
    const session = uniqueSession();

    const sender = track("sender");
    await sender.connect();
    await sender.join(session, { create: true });

    const receiver = track("receiver");
    await receiver.connect();
    await receiver.join(session, { create: true });

    const received = new Promise<StarfishFrame>((resolve) => {
      receiver.onFrame((frame) => {
        if (frame.header.resource === "message" && frame.header.method === "message")
          resolve(frame);
      });
    });

    sender.messaging.send(receiver.clientId!, { gesture: "wave" });

    const message = await received;
    expect(message.header.from).toBe(sender.clientId);
    expect(message.payload).toEqual({ gesture: "wave" });
  });

  it("send() to multiple recipients delivers to all", async () => {
    const session = uniqueSession();

    const sender = track("sender");
    await sender.connect();
    await sender.join(session, { create: true });

    const recv1 = track("recv1");
    await recv1.connect();
    await recv1.join(session, { create: true });

    const recv2 = track("recv2");
    await recv2.connect();
    await recv2.join(session, { create: true });

    const p1 = new Promise<StarfishFrame>((resolve) => {
      recv1.onFrame((f) => {
        if (f.header.resource === "message" && f.header.method === "message") resolve(f);
      });
    });
    const p2 = new Promise<StarfishFrame>((resolve) => {
      recv2.onFrame((f) => {
        if (f.header.resource === "message" && f.header.method === "message") resolve(f);
      });
    });

    sender.messaging.send([recv1.clientId!, recv2.clientId!], { command: "stop" });

    const [m1, m2] = await Promise.all([p1, p2]);
    expect(m1.payload).toEqual({ command: "stop" });
    expect(m2.payload).toEqual({ command: "stop" });
  });

  it("broadcast() delivers to all session clients", async () => {
    const session = uniqueSession();

    const broadcaster = track("broadcaster");
    await broadcaster.connect();
    await broadcaster.join(session, { create: true });

    const listener = track("listener");
    await listener.connect();
    await listener.join(session, { create: true });

    const received = new Promise<StarfishFrame>((resolve) => {
      listener.onFrame((frame) => {
        if (frame.header.resource === "session" && frame.header.method === "broadcast")
          resolve(frame);
      });
    });

    broadcaster.messaging.broadcast({ alert: "go" });

    const message = await received;
    expect(message.header.from).toBe(broadcaster.clientId);
    expect(message.payload).toEqual({ alert: "go" });
  });

  it("broadcast() with includeSelf delivers to sender too", async () => {
    const session = uniqueSession();

    const client = track("self-bcast");
    await client.connect();
    await client.join(session, { create: true });

    const received = new Promise<StarfishFrame>((resolve) => {
      client.onFrame((frame) => {
        if (frame.header.resource === "session" && frame.header.method === "broadcast")
          resolve(frame);
      });
    });

    client.messaging.broadcast({ echo: true }, { delivery: { includeSelf: true } });

    const message = await received;
    expect(message.payload).toEqual({ echo: true });
  });
});
