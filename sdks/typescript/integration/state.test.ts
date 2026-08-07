import { describe, it, expect, afterEach } from "vitest";
import { createClient, uniqueSession } from "./setup.js";
import type { StarfishClient, StateResult } from "../src/index.js";

describe("SDK: state", () => {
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

  it("set() and get() roundtrip with replace", async () => {
    const session = uniqueSession();
    const client = track("state-test");
    await client.connect();
    await client.join(session, { create: true });

    const saved = await client.state.set({
      key: "score",
      scope: "session",
      op: "replace",
      value: 42,
    });

    expect(saved.key).toBe("score");
    expect(saved.value).toBe(42);
    expect(saved.version).toBeGreaterThanOrEqual(1);

    const fetched = await client.state.get({ key: "score", scope: "session" });
    expect(fetched.value).toBe(42);
    expect(fetched.version).toBe(saved.version);
  });

  it("set() merge does shallow merge", async () => {
    const session = uniqueSession();
    const client = track("merge-test");
    await client.connect();
    await client.join(session, { create: true });

    await client.state.set({
      key: "config",
      scope: "session",
      op: "replace",
      value: { a: 1, b: 2 },
    });

    await client.state.set({
      key: "config",
      scope: "session",
      op: "merge",
      value: { b: 99, c: 3 },
    });

    const result = await client.state.get({ key: "config", scope: "session" });
    expect(result.value).toEqual({ a: 1, b: 99, c: 3 });
  });

  it("set() counter.add increments", async () => {
    const session = uniqueSession();
    const client = track("counter-test");
    await client.connect();
    await client.join(session, { create: true });

    await client.state.set({
      key: "counter",
      scope: "session",
      op: "replace",
      value: 10,
    });

    const result = await client.state.set({
      key: "counter",
      scope: "session",
      op: "counter.add",
      value: 5,
    });

    expect(result.value).toBe(15);
  });

  it("set() with expectedVersion succeeds on match", async () => {
    const session = uniqueSession();
    const client = track("occ-test");
    await client.connect();
    await client.join(session, { create: true });

    const v1 = await client.state.set({
      key: "versioned",
      scope: "session",
      op: "replace",
      value: "v1",
      expectedVersion: 0,
    });
    expect(v1.version).toBe(1);

    const v2 = await client.state.set({
      key: "versioned",
      scope: "session",
      op: "replace",
      value: "v2",
      expectedVersion: 1,
    });
    expect(v2.version).toBe(2);
    expect(v2.value).toBe("v2");
  });

  it("set() with expectedVersion rejects on mismatch", async () => {
    const session = uniqueSession();
    const client = track("conflict-test");
    await client.connect();
    await client.join(session, { create: true });

    await client.state.set({
      key: "conflict",
      scope: "session",
      op: "replace",
      value: "original",
    });

    await expect(
      client.state.set({
        key: "conflict",
        scope: "session",
        op: "replace",
        value: "bad",
        expectedVersion: 999,
      }),
    ).rejects.toThrow();
  });

  it("state.changed events arrive via changed$", async () => {
    const session = uniqueSession();

    const writer = track("writer");
    await writer.connect();
    await writer.join(session, { create: true });

    const observer = track("observer");
    await observer.connect();
    await observer.join(session, { create: true });

    const changed = new Promise<StateResult>((resolve) => {
      observer.state.changes$.subscribe(resolve);
    });

    await writer.state.set({
      key: "color",
      scope: "session",
      op: "replace",
      value: "blue",
    });

    const result = await changed;
    expect(result.key).toBe("color");
    expect(result.value).toBe("blue");
  });

  it("key$() filters state.changed to specific key", async () => {
    const session = uniqueSession();

    const writer = track("writer");
    await writer.connect();
    await writer.join(session, { create: true });

    const observer = track("observer");
    await observer.connect();
    await observer.join(session, { create: true });

    const colorChanges: StateResult[] = [];
    observer.state.keyChanges$("color").subscribe((r) => colorChanges.push(r));

    const scoreChanges: StateResult[] = [];
    observer.state.keyChanges$("score").subscribe((r) => scoreChanges.push(r));

    await writer.state.set({
      key: "color",
      scope: "session",
      op: "replace",
      value: "red",
    });

    await writer.state.set({
      key: "score",
      scope: "session",
      op: "replace",
      value: 100,
    });

    // Wait for events to propagate
    await new Promise((r) => setTimeout(r, 500));

    expect(colorChanges).toHaveLength(1);
    expect(colorChanges[0].value).toBe("red");
    expect(scoreChanges).toHaveLength(1);
    expect(scoreChanges[0].value).toBe(100);
  });

  it("set.add() and set.remove() manage a set", async () => {
    const session = uniqueSession();
    const client = track("set-ops");
    await client.connect();
    await client.join(session, { create: true });

    await client.state.set({ key: "tags", scope: "session", op: "set.add", value: "red" });
    await client.state.set({ key: "tags", scope: "session", op: "set.add", value: "blue" });

    const afterAdd = await client.state.get<string[]>({ key: "tags", scope: "session" });
    expect(afterAdd.value).toContain("red");
    expect(afterAdd.value).toContain("blue");

    await client.state.set({ key: "tags", scope: "session", op: "set.remove", value: "red" });

    const afterRemove = await client.state.get<string[]>({ key: "tags", scope: "session" });
    expect(afterRemove.value).toContain("blue");
    expect(afterRemove.value).not.toContain("red");
  });

  it("list.add() and list.remove() preserve order", async () => {
    const session = uniqueSession();
    const client = track("list-ops");
    await client.connect();
    await client.join(session, { create: true });

    await client.state.set({ key: "queue", scope: "session", op: "list.add", value: "first" });
    await client.state.set({ key: "queue", scope: "session", op: "list.add", value: "second" });

    const afterAdd = await client.state.get({ key: "queue", scope: "session" });
    expect(afterAdd.value).toEqual(["first", "second"]);

    await client.state.set({ key: "queue", scope: "session", op: "list.remove", value: "first" });

    const afterRemove = await client.state.get({ key: "queue", scope: "session" });
    expect(afterRemove.value).toEqual(["second"]);
  });

  it("delete removes a key", async () => {
    const session = uniqueSession();
    const client = track("delete-test");
    await client.connect();
    await client.join(session, { create: true });

    await client.state.set({ key: "temp", scope: "session", op: "replace", value: "exists" });
    await client.state.set({ key: "temp", scope: "session", op: "delete" });

    const fetched = await client.state.get({ key: "temp", scope: "session" });
    expect(fetched.value).toBeNull();
  });

  it("self-scoped state is not readable by another client", async () => {
    const session = uniqueSession();

    const writer = track("writer");
    await writer.connect();
    await writer.join(session, { create: true });

    await writer.state.set({
      key: "secret",
      scope: "self",
      op: "replace",
      value: "private-data",
    });

    // The writer reads back its own self-scoped value.
    const own = await writer.state.get({ key: "secret", scope: "self" });
    expect(own.value).toBe("private-data");

    // A second client's self store is its own; it never wrote "secret".
    const reader = track("reader");
    await reader.connect();
    await reader.join(session, { create: true });

    const other = await reader.state.get({ key: "secret", scope: "self" });
    expect(other.value).toBeNull();
  });
});
