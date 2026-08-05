import { describe, it, expect, afterEach } from "vitest";
import { createClient, uniqueSession, uniqueProject } from "./setup.js";
import type { StarfishClient } from "../src/index.js";

// End-to-end conformance for the multi-client feature (protocol §3.5 projects,
// §6.1 session instances, §25 rule 10). These exercise project/instance
// through the public SDK API against a running server, over the wire — they
// cannot inspect server internals, so isolation is asserted purely through
// client-observable state: session membership, presence, data reads, and pool
// matches.
//
// The authenticator scenario (project override / `project.forbidden`)
// requires a server configured with a custom authenticator, which the shared
// allow-all test server never triggers; it is covered by the server unit tests
// (servers/typescript/src/multi_client.test.ts,
// servers/golang/starfish/multi_client_test.go).

describe("SDK: multi-client", () => {
  const clients: StarfishClient[] = [];
  const track = (name?: string, project?: string) => {
    const c = createClient(name, project);
    clients.push(c);
    return c;
  };

  afterEach(async () => {
    await Promise.all(clients.map((c) => c.disconnect()));
    clients.length = 0;
  });

  // --- Project isolation ---

  describe("project isolation", () => {
    it("same session name in different projects stays isolated", async () => {
      const session = uniqueSession();
      const projA = uniqueProject();
      const projB = uniqueProject();

      const a = track("a", projA);
      await a.connect();
      await a.join(session, { create: true });

      const b = track("b", projB);
      await b.connect();
      await b.join(session, { create: true });

      // Effective projects are echoed back distinctly.
      expect(a.project).toBe(projA);
      expect(b.project).toBe(projB);

      // Each joined a session of the same name but sees only itself.
      expect(a.clients$.value.map((c) => c.id)).toEqual([a.clientId]);
      expect(b.clients$.value.map((c) => c.id)).toEqual([b.clientId]);
      expect(a.peers$.value).toHaveLength(0);
      expect(b.peers$.value).toHaveLength(0);
    });

    it("does not leak presence across projects", async () => {
      const session = uniqueSession();

      const a = track("a", uniqueProject());
      await a.connect();
      await a.join(session, { create: true });

      const b = track("b", uniqueProject());
      await b.connect();
      await b.join(session, { create: true });

      a.presence.set({ role: "dancer" });

      // Give any (erroneous) cross-project presence time to propagate.
      await new Promise((r) => setTimeout(r, 300));

      expect(b.presence$.value.size).toBe(0);
    });

    it("does not leak session data across projects", async () => {
      const session = uniqueSession();

      const a = track("a", uniqueProject());
      await a.connect();
      await a.join(session, { create: true });

      const b = track("b", uniqueProject());
      await b.connect();
      await b.join(session, { create: true });

      await a.state.set({ key: "score", scope: "session", op: "replace", value: 42 });

      // A reads its own store; B's identically-named session in another
      // project has an independent (empty) store.
      const aRead = await a.state.get({ key: "score", scope: "session" });
      const bRead = await b.state.get({ key: "score", scope: "session" });
      expect(aRead.value).toBe(42);
      expect(bRead.value).toBeNull();
      expect(bRead.version).toBe(0);
    });
  });

  // --- Session instances ---

  describe("session instances", () => {
    it("different instances of the same name are distinct sessions", async () => {
      const session = uniqueSession();
      const proj = uniqueProject();

      const a = track("a", proj);
      await a.connect();
      await a.join(session, { instance: "monday", create: true });

      const b = track("b", proj);
      await b.connect();
      await b.join(session, { instance: "tuesday", create: true });

      expect(a.peers$.value).toHaveLength(0);
      expect(b.peers$.value).toHaveLength(0);
    });

    it("same (project, name, instance) merges", async () => {
      const session = uniqueSession();
      const proj = uniqueProject();

      const a = track("a", proj);
      await a.connect();
      await a.join(session, { instance: "monday", create: true });

      const b = track("b", proj);
      await b.connect();
      await b.join(session, { instance: "monday", create: true });

      expect(b.peers$.value.map((c) => c.id)).toContain(a.clientId);
      // A observes B connecting into the shared instance.
      const bJoined = await waitFor(() => a.peers$.value.some((c) => c.id === b.clientId));
      expect(bJoined).toBe(true);
    });
  });

  // --- Backwards compatibility ---

  describe("backwards compatibility", () => {
    it("clients omitting project/instance merge as default/default", async () => {
      const session = uniqueSession();

      const a = track("a");
      await a.connect();
      await a.join(session, { create: true });

      const b = track("b");
      await b.connect();
      await b.join(session, { create: true });

      // Effective project defaults to "default".
      expect(a.project).toBe("default");
      expect(b.project).toBe("default");

      // They land in the same session and see each other.
      expect(b.peers$.value.map((c) => c.id)).toContain(a.clientId);
      const bJoined = await waitFor(() => a.peers$.value.some((c) => c.id === b.clientId));
      expect(bJoined).toBe(true);
    });
  });

  // --- Ambiguous instance ---

  describe("ambiguous instance", () => {
    it("second join of the same name with a different instance is rejected", async () => {
      const session = uniqueSession();
      const a = track("a", uniqueProject());
      await a.connect();
      await a.join(session, { instance: "monday", create: true });

      await expect(a.join(session, { instance: "tuesday", create: true })).rejects.toMatchObject({
        code: "session.ambiguous_instance",
      });
    });

    it("re-joining the same name and instance succeeds", async () => {
      const session = uniqueSession();
      const a = track("a", uniqueProject());
      await a.connect();
      await a.join(session, { instance: "monday", create: true });

      // Same (name, instance) again is not ambiguous.
      await expect(a.join(session, { instance: "monday", create: true })).resolves.toBeDefined();
    });
  });

  // --- Pool isolation ---

  describe("pool isolation", () => {
    it("matchmaking pairs only within a project", async () => {
      const pool = `pool-${uniqueSession()}`;

      // Two clients in *different* projects enter the same pool name.
      const a = track("a", uniqueProject());
      await a.connect();
      await a.join(uniqueSession(), { create: true });
      const b = track("b", uniqueProject());
      await b.connect();
      await b.join(uniqueSession(), { create: true });

      let matched = false;
      a.pool.matched$.subscribe(() => (matched = true));
      b.pool.matched$.subscribe(() => (matched = true));

      await a.pool.enter(pool, { groupSize: 2, create: true });
      await b.pool.enter(pool, { groupSize: 2, create: true });

      await new Promise((r) => setTimeout(r, 800));
      expect(matched).toBe(false);
    });

    it("matchmaking pairs within a shared project", async () => {
      const proj = uniqueProject();
      const pool = `pool-${uniqueSession()}`;

      const a = track("a", proj);
      await a.connect();
      await a.join(uniqueSession(), { create: true });
      const b = track("b", proj);
      await b.connect();
      await b.join(uniqueSession(), { create: true });

      const aMatched = firstEvent(a);
      const bMatched = firstEvent(b);

      await a.pool.enter(pool, { groupSize: 2, create: true });
      await b.pool.enter(pool, { groupSize: 2, create: true });

      const [ma, mb] = await Promise.all([aMatched, bMatched]);
      expect(ma.pool).toBe(pool);
      expect(mb.pool).toBe(pool);
    });
  });
});

// Resolves when `predicate` becomes true, polling briefly; resolves false on
// timeout. Used for observing peer arrival without a dedicated event hook.
async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return predicate();
}

// Resolves with the first pool `matched` event for a client.
function firstEvent(client: StarfishClient): Promise<{ pool: string; session: string }> {
  return new Promise((resolve) => {
    const unsub = client.pool.matched$.subscribe((e) => {
      unsub();
      resolve(e);
    });
  });
}
