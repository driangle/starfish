import { describe, it, expect, afterEach, beforeAll } from "vitest";
import { createClient, uniqueProject, provisionProject, hasControlPlane } from "./setup.js";
import {
  poolClients,
  uniquePool,
  memberIds,
  firstMatched,
  nextPoolError,
  waitFor,
  delay,
  SHORT_TIMEOUT,
} from "./pool-helpers.js";

// Error-code coverage, pool lifecycle, policy-based entry, and resume for the
// pool matchmaking feature, driven through the public SDK against a running
// server. Happy-path mode coverage lives in pool.test.ts.
//
// Awaited ops (`enter`, `assign`) reject with a `StarfishError` whose `.code` is
// the server code. Fire-and-forget ops (`claim`, `leave`) surface failures on
// the frame stream instead — observed via `nextPoolError`.

describe("SDK: pool error codes", () => {
  const { track, cleanup } = poolClients();
  afterEach(cleanup);

  it("pool.not_found: entering a missing pool with create: false rejects", async () => {
    const a = await track();
    await expect(
      a.pool.enter(uniquePool(), { groupSize: 2, mode: "auto", create: false }),
    ).rejects.toMatchObject({ code: "pool.not_found" });
  });

  it("pool.not_member: leaving a pool you never entered", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();

    // a creates the pool so it exists; b never enters it.
    await a.pool.enter(pool, { groupSize: 2, mode: "claim", create: true });

    const error = nextPoolError(b);
    b.pool.leave(pool);
    expect((await error).code).toBe("pool.not_member");
  });

  it("pool.mode_mismatch: claiming in an auto-mode pool", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();

    await a.pool.enter(pool, { groupSize: 3, mode: "auto", create: true });
    await b.pool.enter(pool, { groupSize: 3, mode: "auto", create: true });

    const error = nextPoolError(a);
    a.pool.claim(pool, b.clientId!);
    expect((await error).code).toBe("pool.mode_mismatch");
  });

  it("pool.target_not_found: claiming a non-existent target", async () => {
    const pool = uniquePool();
    const a = await track();

    await a.pool.enter(pool, { groupSize: 2, mode: "claim", create: true });

    const error = nextPoolError(a);
    a.pool.claim(pool, "nonexistent-client-id");
    expect((await error).code).toBe("pool.target_not_found");
  });

  it("pool.invalid_group: assigning a group whose size != groupSize", async () => {
    const pool = uniquePool();
    const mm = await track();
    const a = await track();

    await mm.pool.enter(pool, {
      groupSize: 2,
      mode: "delegated",
      role: "matchmaker",
      create: true,
    });
    await a.pool.enter(pool, { groupSize: 2, mode: "delegated", create: true });
    await waitFor(() => memberIds(mm.pool.members$.value).includes(a.clientId!));

    await expect(mm.pool.assign(pool, [[a.clientId!]])).rejects.toMatchObject({
      code: "pool.invalid_group",
    });
  });

  it("pool.role_required: a non-matchmaker calling assign", async () => {
    const pool = uniquePool();
    const mm = await track();
    const a = await track();
    const b = await track();

    await mm.pool.enter(pool, {
      groupSize: 2,
      mode: "delegated",
      role: "matchmaker",
      create: true,
    });
    await a.pool.enter(pool, { groupSize: 2, mode: "delegated", create: true });
    await b.pool.enter(pool, { groupSize: 2, mode: "delegated", create: true });

    await expect(a.pool.assign(pool, [[a.clientId!, b.clientId!]])).rejects.toMatchObject({
      code: "pool.role_required",
    });
  });

  // The protocol has no `pool.already_matched`: a matched member is removed from
  // the pool, so a later claim by/against it fails membership first. This pins
  // that observable behavior (re-claim after a match → pool.not_member).
  it("re-claim after a match returns pool.not_member (no already_matched state)", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();
    const c = await track();

    for (const client of [a, b, c]) {
      await client.pool.enter(pool, { groupSize: 2, mode: "claim", create: true });
    }
    await waitFor(() => memberIds(a.pool.members$.value).length >= 2);

    const matchA = firstMatched(a);
    a.pool.claim(pool, b.clientId!);
    await matchA;

    // a was removed from the pool on match; claiming again is not-a-member.
    const error = nextPoolError(a);
    a.pool.claim(pool, c.clientId!);
    expect((await error).code).toBe("pool.not_member");
  });
});

describe("SDK: pool policy errors", () => {
  const { track, cleanup } = poolClients();
  afterEach(cleanup);

  // Policy-based entry against an implicit Project (no declared policies): the
  // two policy error codes are reachable without provisioning a Project.
  it("pool.policy_not_found: referencing an undeclared policy", async () => {
    const a = await track();
    await expect(a.pool.enter({ policy: "does-not-exist" })).rejects.toMatchObject({
      code: "pool.policy_not_found",
    });
  });

  it("pool.policy_required: default-policy entry with no default declared", async () => {
    const a = await track();
    await expect(a.pool.enter({})).rejects.toMatchObject({
      code: "pool.policy_required",
    });
  });
});

describe("SDK: pool lifecycle", () => {
  const { track, cleanup } = poolClients();
  afterEach(cleanup);

  it("a pool is destroyed when its last member leaves", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();

    await a.pool.enter(pool, { groupSize: 2, mode: "auto", create: true });
    a.pool.leave(pool);

    // Give the leave time to reach the server and tear the empty pool down.
    await delay(200);

    await expect(
      b.pool.enter(pool, { groupSize: 2, mode: "auto", create: false }),
    ).rejects.toMatchObject({ code: "pool.not_found" });
  });
});

// Resume is optional (mirrors resume.test.ts). A member is retained server-side
// for the resume window (default 30s), so a peer never sees it leave across a
// disconnect + resume within that window.
describe("SDK: pool resume", () => {
  const { track, cleanup } = poolClients();
  afterEach(cleanup);

  it("membership is preserved for peers across a disconnect + resume", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();

    await a.pool.enter(pool, { groupSize: 2, mode: "claim", create: true });
    await b.pool.enter(pool, { groupSize: 2, mode: "claim", create: true });
    await waitFor(() => memberIds(b.pool.members$.value).includes(a.clientId!));

    let bSawLeave = false;
    b.on((f) => {
      if (f.header.resource === "pool" && f.header.method === "member-left") bSawLeave = true;
    });

    // a drops without leaving, then resumes with its stored token (within window).
    await a.disconnect();
    await delay(SHORT_TIMEOUT);
    await a.connect();

    // b never saw a leave, and still lists a as a member.
    expect(bSawLeave).toBe(false);
    expect(memberIds(b.pool.members$.value)).toContain(a.clientId);
  });
});

// Policy-based matchmaking requires the control plane to provision a declared
// Project; skipped when the server was not started with a management key.
(hasControlPlane ? describe : describe.skip)("SDK: pool policy-based entry", () => {
  const { track, cleanup } = poolClients();
  afterEach(cleanup);

  let project: string;

  beforeAll(async () => {
    project = uniqueProject();
    const ok = await provisionProject(project, [
      { name: "duos", mode: "auto", groupSize: 2, default: true },
    ]);
    if (!ok) throw new Error("failed to provision policy Project via control plane");
  });

  it("named policy: two clients matched into a session with no client-side config", async () => {
    const a = track(createClient("policy-a", project));
    const b = track(createClient("policy-b", project));

    // joinProject connects (declaring the Project), enters the named policy,
    // awaits the match, and joins the minted session.
    const [ja, jb] = await Promise.all([
      a.joinProject(project, { policy: "duos" }),
      b.joinProject(project, { policy: "duos" }),
    ]);

    const sessionA = ja.header.session;
    expect(sessionA).toBeTruthy();
    expect(jb.header.session).toBe(sessionA);
    expect(a.peers$.value.map((c) => c.id)).toContain(b.clientId);
  });

  it("default-policy resolution: entering with no policy uses the Project default", async () => {
    const a = track(createClient("default-a", project));
    const b = track(createClient("default-b", project));

    const [ja, jb] = await Promise.all([a.joinProject(project), b.joinProject(project)]);

    expect(ja.header.session).toBeTruthy();
    expect(jb.header.session).toBe(ja.header.session);
  });
});
