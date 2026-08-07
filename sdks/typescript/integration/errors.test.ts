import { describe, it, expect, afterEach } from "vitest";
import { createClient, uniqueSession } from "./setup.js";
import { StarfishError } from "../src/index.js";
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

describe("SDK: error handling", () => {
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

  it("join without create on a nonexistent session rejects with session.not_found", async () => {
    const client = track("joiner");
    await client.connect();

    await expect(client.join(uniqueSession(), { create: false })).rejects.toMatchObject({
      code: "session.not_found",
    });
  });

  it("join failure surfaces a StarfishError carrying the server code", async () => {
    const client = track("joiner");
    await client.connect();

    const error = await client
      .join(uniqueSession(), { create: false })
      .then(() => undefined)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(StarfishError);
    expect((error as StarfishError).code).toBe("session.not_found");
  });

  it("sending to a nonexistent client yields a client.not_found error frame", async () => {
    const session = uniqueSession();
    const client = track("sender");
    await client.connect();
    await client.join(session, { create: true });

    // messaging.send is fire-and-forget: the server's error reply arrives as an
    // unmatched frame on the event stream rather than a rejected promise.
    const errors: StarfishFrame[] = [];
    client.onFrame((frame) => {
      if ((frame.payload as { status?: string })?.status === "error") errors.push(frame);
    });

    client.messaging.send("nonexistent_client_id", { data: "test" });

    await waitUntil(() => errors.length > 0);
    const err = errors[0].payload as { error?: { code?: string } };
    expect(err.error?.code).toBe("client.not_found");
  });
});
