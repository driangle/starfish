import { describe, it, expect, afterEach } from "vitest";
import { StarfishTestClient } from "./helpers/client.js";
import { stateSetFrame, stateGetFrame } from "./helpers/frames.js";
import { uniqueSession } from "./helpers/setup.js";

describe("shared state", () => {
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

  it("state.set replace returns state.set with version", async () => {
    const session = uniqueSession();
    const client = await track();
    await client.hello();
    await client.join(session);

    const set = stateSetFrame(session, "score", {
      scope: "session",
      op: "replace",
      value: 42,
    });
    await client.send(set);

    const saved = await client.waitForReply(set.header.id);
    expect(saved.header.resource).toBe("state");
    expect(saved.header.method).toBe("set");
    expect(saved.payload?.key).toBe("score");
    expect(saved.payload?.value).toBe(42);
    expect(saved.payload?.version).toBeDefined();
    expect(typeof saved.payload?.version).toBe("number");
    expect(saved.payload?.version).toBeGreaterThanOrEqual(1);
  });

  it("state.set triggers state.changed broadcast to other clients", async () => {
    const session = uniqueSession();

    const writer = await track();
    await writer.hello({ name: "writer" });
    await writer.join(session);

    const observer = await track();
    await observer.hello({ name: "observer" });
    await observer.join(session);

    // Drain events
    await writer.drain(300);

    const set = stateSetFrame(session, "color", {
      scope: "session",
      op: "replace",
      value: "blue",
    });
    await writer.send(set);

    const changed = await observer.waitForType("state.changed");
    expect(changed.header.session).toBe(session);
    expect(changed.payload?.key).toBe("color");
    expect(changed.payload?.value).toBe("blue");
    expect(changed.payload?.scope).toBe("session");
    expect(changed.payload?.op).toBe("replace");
    expect(changed.payload?.version).toBeDefined();
    expect(changed.payload?.updatedBy).toBe(writer.clientId);
  });

  it("state.get returns state.value", async () => {
    const session = uniqueSession();
    const client = await track();
    await client.hello();
    await client.join(session);

    // Set first
    const set = stateSetFrame(session, "name", {
      scope: "session",
      op: "replace",
      value: "starfish",
    });
    await client.send(set);
    await client.waitForReply(set.header.id);

    // Get
    const get = stateGetFrame(session, "name", "session");
    await client.send(get);
    const value = await client.waitForReply(get.header.id);

    expect(value.header.resource).toBe("state");
    expect(value.header.method).toBe("get");
    expect(value.payload?.key).toBe("name");
    expect(value.payload?.value).toBe("starfish");
    expect(value.payload?.version).toBeDefined();
  });

  it("state.set merge does shallow merge", async () => {
    const session = uniqueSession();
    const client = await track();
    await client.hello();
    await client.join(session);

    // Initial replace
    const set1 = stateSetFrame(session, "config", {
      scope: "session",
      op: "replace",
      value: { a: 1, b: 2 },
    });
    await client.send(set1);
    await client.waitForReply(set1.header.id);

    // Merge
    const set2 = stateSetFrame(session, "config", {
      scope: "session",
      op: "merge",
      value: { b: 99, c: 3 },
    });
    await client.send(set2);
    await client.waitForReply(set2.header.id);

    // Verify merged result
    const get = stateGetFrame(session, "config", "session");
    await client.send(get);
    const value = await client.waitForReply(get.header.id);

    expect(value.payload?.value).toEqual({ a: 1, b: 99, c: 3 });
  });

  it("state.set counter.add increments value", async () => {
    const session = uniqueSession();
    const client = await track();
    await client.hello();
    await client.join(session);

    // Initial value
    const set1 = stateSetFrame(session, "counter", {
      scope: "session",
      op: "replace",
      value: 10,
    });
    await client.send(set1);
    await client.waitForReply(set1.header.id);

    // Add to counter
    const set2 = stateSetFrame(session, "counter", {
      scope: "session",
      op: "counter.add",
      value: 5,
    });
    await client.send(set2);
    const saved = await client.waitForReply(set2.header.id);
    expect(saved.payload?.value).toBe(15);
  });

  it("state.set set.add and set.remove", async () => {
    const session = uniqueSession();
    const client = await track();
    await client.hello();
    await client.join(session);

    // Add to set
    const add1 = stateSetFrame(session, "tags", {
      scope: "session",
      op: "set.add",
      value: "red",
    });
    await client.send(add1);
    await client.waitForReply(add1.header.id);

    const add2 = stateSetFrame(session, "tags", {
      scope: "session",
      op: "set.add",
      value: "blue",
    });
    await client.send(add2);
    await client.waitForReply(add2.header.id);

    // Verify
    const get1 = stateGetFrame(session, "tags", "session");
    await client.send(get1);
    const val1 = await client.waitForReply(get1.header.id);
    expect(val1.payload?.value).toContain("red");
    expect(val1.payload?.value).toContain("blue");

    // Remove from set
    const rm = stateSetFrame(session, "tags", {
      scope: "session",
      op: "set.remove",
      value: "red",
    });
    await client.send(rm);
    await client.waitForReply(rm.header.id);

    const get2 = stateGetFrame(session, "tags", "session");
    await client.send(get2);
    const val2 = await client.waitForReply(get2.header.id);
    expect(val2.payload?.value).toContain("blue");
    expect(val2.payload?.value).not.toContain("red");
  });

  it("state.set list.add and list.remove", async () => {
    const session = uniqueSession();
    const client = await track();
    await client.hello();
    await client.join(session);

    // Add to list
    const add1 = stateSetFrame(session, "queue", {
      scope: "session",
      op: "list.add",
      value: "first",
    });
    await client.send(add1);
    await client.waitForReply(add1.header.id);

    const add2 = stateSetFrame(session, "queue", {
      scope: "session",
      op: "list.add",
      value: "second",
    });
    await client.send(add2);
    await client.waitForReply(add2.header.id);

    // Verify order
    const get1 = stateGetFrame(session, "queue", "session");
    await client.send(get1);
    const val1 = await client.waitForReply(get1.header.id);
    expect(val1.payload?.value).toEqual(["first", "second"]);

    // Remove
    const rm = stateSetFrame(session, "queue", {
      scope: "session",
      op: "list.remove",
      value: "first",
    });
    await client.send(rm);
    await client.waitForReply(rm.header.id);

    const get2 = stateGetFrame(session, "queue", "session");
    await client.send(get2);
    const val2 = await client.waitForReply(get2.header.id);
    expect(val2.payload?.value).toEqual(["second"]);
  });

  it("state.set delete removes key", async () => {
    const session = uniqueSession();
    const client = await track();
    await client.hello();
    await client.join(session);

    // Create key
    const set = stateSetFrame(session, "temp", {
      scope: "session",
      op: "replace",
      value: "exists",
    });
    await client.send(set);
    await client.waitForReply(set.header.id);

    // Delete it
    const del = stateSetFrame(session, "temp", {
      scope: "session",
      op: "delete",
    });
    await client.send(del);
    await client.waitForReply(del.header.id);

    // Get should return null/empty
    const get = stateGetFrame(session, "temp", "session");
    await client.send(get);
    const value = await client.waitForReply(get.header.id);
    expect(value.payload?.value).toBeNull();
  });

  it("optimistic concurrency succeeds when version matches", async () => {
    const session = uniqueSession();
    const client = await track();
    await client.hello();
    await client.join(session);

    // Create with version 0 (new key)
    const set1 = stateSetFrame(session, "versioned", {
      scope: "session",
      op: "replace",
      value: "v1",
      expectedVersion: 0,
    });
    await client.send(set1);
    const saved1 = await client.waitForReply(set1.header.id);
    expect(saved1.header.resource).toBe("state");
    expect(saved1.header.method).toBe("set");
    expect(saved1.payload?.version).toBe(1);

    // Update with correct version
    const set2 = stateSetFrame(session, "versioned", {
      scope: "session",
      op: "replace",
      value: "v2",
      expectedVersion: 1,
    });
    await client.send(set2);
    const saved2 = await client.waitForReply(set2.header.id);
    expect(saved2.header.resource).toBe("state");
    expect(saved2.header.method).toBe("set");
    expect(saved2.payload?.version).toBe(2);
    expect(saved2.payload?.value).toBe("v2");
  });

  it("optimistic concurrency fails with version mismatch", async () => {
    const session = uniqueSession();
    const client = await track();
    await client.hello();
    await client.join(session);

    // Create
    const set1 = stateSetFrame(session, "conflict-key", {
      scope: "session",
      op: "replace",
      value: "original",
    });
    await client.send(set1);
    const saved1 = await client.waitForReply(set1.header.id);
    const currentVersion = saved1.payload?.version;

    // Try to update with wrong version
    const set2 = stateSetFrame(session, "conflict-key", {
      scope: "session",
      op: "replace",
      value: "conflict",
      expectedVersion: (currentVersion as number) + 100,
    });
    await client.send(set2);
    const error = await client.waitForReply(set2.header.id);

    expect((error.payload as any)?.status).toBe("error");
    expect((error.payload as any)?.error?.code).toBe("state.conflict");
    expect((error.payload as any)?.error?.retry).toBe(true);
    expect((error.payload as any)?.details?.expectedVersion).toBe((currentVersion as number) + 100);
    expect((error.payload as any)?.details?.actualVersion).toBe(currentVersion);
    expect((error.payload as any)?.details?.currentValue).toBe("original");
  });

  it("self-scoped state is not readable by other clients", async () => {
    const session = uniqueSession();

    const writer = await track();
    await writer.hello({ name: "writer" });
    await writer.join(session);

    // Set to self scope
    const set = stateSetFrame(session, "secret", {
      scope: "self",
      op: "replace",
      value: "private-data",
    });
    await writer.send(set);
    await writer.waitForReply(set.header.id);

    // Other client should not see state.changed for self-scoped state
    const reader = await track();
    await reader.hello({ name: "reader" });
    await reader.join(session);

    // Reader tries to get self-scoped key from writer — should get null or error
    const get = stateGetFrame(session, "secret", "self");
    await reader.send(get);
    const value = await reader.waitForReply(get.header.id);

    // Self-scoped state belongs to the requesting client, not the writer
    // Reader's own "secret" key should be null/empty since they never wrote it
    expect(value.payload?.value).toBeNull();
  });
});
