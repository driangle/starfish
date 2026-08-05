import { describe, it, expect, afterEach } from "vitest";
import { StarfishTestClient } from "./helpers/client.js";
import { unsubscribeFrame, presenceFrame, stateSetFrame } from "./helpers/frames.js";
import { uniqueSession } from "./helpers/setup.js";

// Coverage for the resource-specific error codes a default-config server
// actually emits. Each test drives the failing path and asserts the exact
// `payload.error.code`. (Auth codes are covered by the future auth work;
// session.full / rate_limited / resume.* / state.forbidden were removed from the
// protocol as unreachable — see task 01kxjcjqg.)
describe("error codes", () => {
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

  // A single client joined to a fresh session.
  const joined = async () => {
    const session = uniqueSession();
    const client = await track();
    await client.hello();
    await client.join(session);
    return { session, client };
  };

  const errorCode = (frame: { payload?: Record<string, unknown> }): string | undefined =>
    (frame.payload as any)?.error?.code;

  it("topic.not_subscribed — unsubscribing from a topic the client never subscribed to", async () => {
    const { session, client } = await joined();

    const unsub = unsubscribeFrame(session, "never-subscribed");
    await client.send(unsub);

    const reply = await client.waitForReply(unsub.header.id);
    expect((reply.payload as any)?.status).toBe("error");
    expect(errorCode(reply)).toBe("topic.not_subscribed");
  });

  it("payload.too_large — presence payload exceeding the 8 KB limit", async () => {
    const { session, client } = await joined();

    // ~9 KB payload: over MAX_PRESENCE_SIZE (8 KB) but well under the 64 KB
    // WebSocket frame limit, so it reaches the presence handler's size check.
    const pres = presenceFrame(session, { blob: "x".repeat(9000) });
    await client.send(pres);

    const reply = await client.waitForReply(pres.header.id);
    expect((reply.payload as any)?.status).toBe("error");
    expect(errorCode(reply)).toBe("payload.too_large");
  });

  it("state.invalid_op — state.set with an unknown operation", async () => {
    const { session, client } = await joined();

    const set = stateSetFrame(session, "score", { scope: "session", op: "bogus", value: {} });
    await client.send(set);

    const reply = await client.waitForReply(set.header.id);
    expect((reply.payload as any)?.status).toBe("error");
    expect(errorCode(reply)).toBe("state.invalid_op");
  });
});
