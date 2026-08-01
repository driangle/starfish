import { describe, it, expect, afterEach } from "vitest";
import {
  poolClients,
  uniquePool,
  peerIds,
  memberIds,
  firstMatched,
  firstProposal,
  firstClaimRejected,
  nextPoolResponse,
  collectPoolFrames,
  countPoolFrames,
  waitFor,
  settledFalse,
  delay,
  SHORT_TIMEOUT,
} from "./pool-helpers.js";

// End-to-end conformance for the five pool matchmaking modes (§7.3, §7.9)
// exercised through the public SDK against a running server. These cannot
// inspect server internals, so behavior is asserted purely through
// client-observable state: `matched$`, `members$`, `proposal$`,
// `claimRejected$`, and the raw frame stream (`client.on`).
//
// Member-event visibility differs by mode: auto emits none; claim/mutual/propose
// broadcast to all members; delegated only to the matchmaker-role client. Error
// codes, lifecycle, policy entry, and resume live in pool-errors.test.ts.

describe("SDK: pool auto mode", () => {
  const { track, cleanup } = poolClients();
  afterEach(cleanup);

  it("FIFO pair match: two clients are matched with each other in peers", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();

    const matchA = firstMatched(a);
    const matchB = firstMatched(b);

    await a.pool.enter(pool, { groupSize: 2, mode: "auto", create: true });
    await b.pool.enter(pool, { groupSize: 2, mode: "auto", create: true });

    const [ra, rb] = await Promise.all([matchA, matchB]);

    expect(ra.pool).toBe(pool);
    expect(typeof ra.session).toBe("string");
    expect(ra.session.length).toBeGreaterThan(0);
    expect(ra.session).toBe(rb.session);
    expect(peerIds(ra.peers)).toContain(b.clientId);
    expect(peerIds(rb.peers)).toContain(a.clientId);
  });

  it("filter match: compatible attribute filters pair; a non-matching client is left out", async () => {
    const pool = uniquePool();
    const host = await track();
    const spectator = await track();
    const guest = await track();

    const matchHost = firstMatched(host);
    const matchGuest = firstMatched(guest);
    let spectatorMatched = false;
    spectator.pool.matched$.subscribe(() => (spectatorMatched = true));

    // host wants a guest; spectator wants a host but is neither party's target.
    await host.pool.enter(pool, {
      groupSize: 2,
      mode: "auto",
      create: true,
      attributes: { role: "host" },
      filter: { role: "guest" },
    });
    await spectator.pool.enter(pool, {
      groupSize: 2,
      mode: "auto",
      create: true,
      attributes: { role: "spectator" },
      filter: { role: "host" },
    });

    // host + spectator cannot pair (spectator is not a guest), so no match yet.
    expect(await settledFalse(matchHost)).toBe(true);

    // guest completes the mutually-compatible host/guest pair.
    await guest.pool.enter(pool, {
      groupSize: 2,
      mode: "auto",
      create: true,
      attributes: { role: "guest" },
      filter: { role: "host" },
    });

    const [rHost, rGuest] = await Promise.all([matchHost, matchGuest]);
    expect(rHost.session).toBe(rGuest.session);
    expect(peerIds(rHost.peers)).toContain(guest.clientId);
    expect(spectatorMatched).toBe(false);
  });

  it("filter mismatch blocks match and emits no member events", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();

    const matchA = firstMatched(a);
    const matchB = firstMatched(b);
    const joinedA = countPoolFrames(a, "member-joined");
    const joinedB = countPoolFrames(b, "member-joined");

    // Incompatible @self filters: each only matches peers sharing its language.
    await a.pool.enter(pool, {
      groupSize: 2,
      mode: "auto",
      create: true,
      attributes: { language: "en" },
      filter: { language: "@self" },
    });
    await b.pool.enter(pool, {
      groupSize: 2,
      mode: "auto",
      create: true,
      attributes: { language: "fr" },
      filter: { language: "@self" },
    });

    expect(await settledFalse(matchA)).toBe(true);
    expect(await settledFalse(matchB)).toBe(true);
    // auto mode never surfaces member visibility.
    expect(joinedA.count).toBe(0);
    expect(joinedB.count).toBe(0);
  });

  it("member invisibility: waiting clients never see member events or roster changes", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();

    const joinedA = countPoolFrames(a, "member-joined");

    // groupSize 3 with only two present: they wait, so no immediate match.
    await a.pool.enter(pool, { groupSize: 3, mode: "auto", create: true });
    await b.pool.enter(pool, { groupSize: 3, mode: "auto", create: true });

    await delay(SHORT_TIMEOUT);

    expect(joinedA.count).toBe(0);
    expect(a.pool.members$.value).toEqual([]);
    expect(b.pool.members$.value).toEqual([]);
  });
});

describe("SDK: pool claim mode", () => {
  const { track, cleanup } = poolClients();
  afterEach(cleanup);

  it("immediate match: claiming a member matches both, and enter exposes the roster", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();

    await a.pool.enter(pool, { groupSize: 2, mode: "claim", create: true });

    // The second joiner sees the existing member in its enter response roster.
    await b.pool.enter(pool, { groupSize: 2, mode: "claim", create: true });
    expect(memberIds(b.pool.members$.value)).toContain(a.clientId);

    const matchA = firstMatched(a);
    const matchB = firstMatched(b);
    a.pool.claim(pool, b.clientId!);

    const [ra, rb] = await Promise.all([matchA, matchB]);
    expect(ra.session).toBe(rb.session);
    expect(ra.session.length).toBeGreaterThan(0);
  });

  it("member visibility: roster updates on join, and members see 'matched' departures", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();
    const c = await track();

    await a.pool.enter(pool, { groupSize: 2, mode: "claim", create: true });

    // a's roster grows as b then c join (pool.member-joined).
    await b.pool.enter(pool, { groupSize: 2, mode: "claim", create: true });
    expect(await waitFor(() => memberIds(a.pool.members$.value).includes(b.clientId!))).toBe(true);

    await c.pool.enter(pool, { groupSize: 2, mode: "claim", create: true });
    expect(await waitFor(() => memberIds(c.pool.members$.value).includes(a.clientId!))).toBe(true);

    // When a claims b, the remaining member c sees both leave with reason "matched".
    const departures = collectPoolFrames(c, "member-left", 2);
    a.pool.claim(pool, b.clientId!);

    const frames = await departures;
    const leftIds = frames.map((f) => f.payload?.memberId).sort();
    expect(leftIds).toEqual([a.clientId, b.clientId].sort());
    for (const f of frames) expect(f.payload?.reason).toBe("matched");
  });

  it("member-left carries reason 'left' when a member leaves", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();

    await a.pool.enter(pool, { groupSize: 2, mode: "claim", create: true });
    await b.pool.enter(pool, { groupSize: 2, mode: "claim", create: true });
    await waitFor(() => memberIds(a.pool.members$.value).includes(b.clientId!));

    const left = collectPoolFrames(a, "member-left", 1);
    b.pool.leave(pool);

    const [frame] = await left;
    expect(frame.payload?.memberId).toBe(b.clientId);
    expect(frame.payload?.reason).toBe("left");
  });
});

describe("SDK: pool mutual mode", () => {
  const { track, cleanup } = poolClients();
  afterEach(cleanup);

  it("pending then matched: a one-sided claim waits; the reciprocal claim matches", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();

    await a.pool.enter(pool, { groupSize: 2, mode: "mutual", create: true });
    await b.pool.enter(pool, { groupSize: 2, mode: "mutual", create: true });

    let aMatched = false;
    a.pool.matched$.subscribe(() => (aMatched = true));

    // a's claim is acknowledged as pending (fire-and-forget ack on the frame stream).
    const pending = nextPoolResponse(a, "claim");
    a.pool.claim(pool, b.clientId!);
    const ack = await pending;
    expect(ack.payload?.status).toBe("pending");
    expect(ack.payload?.target).toBe(b.clientId);
    expect(aMatched).toBe(false);

    // b claims a back → both match.
    const matchA = firstMatched(a);
    const matchB = firstMatched(b);
    b.pool.claim(pool, a.clientId!);

    const [ra, rb] = await Promise.all([matchA, matchB]);
    expect(ra.session).toBe(rb.session);
  });
});

describe("SDK: pool propose mode", () => {
  const { track, cleanup } = poolClients();
  afterEach(cleanup);

  it("accept flow: a proposal reaches the target, and accepting matches both", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();

    await a.pool.enter(pool, {
      groupSize: 2,
      mode: "propose",
      create: true,
      attributes: { name: "alice" },
    });
    await b.pool.enter(pool, { groupSize: 2, mode: "propose", create: true });

    const proposal = firstProposal(b);
    a.pool.claim(pool, b.clientId!);

    const prop = await proposal;
    expect(prop.from).toBe(a.clientId);
    expect(prop.attributes).toMatchObject({ name: "alice" });

    const matchA = firstMatched(a);
    const matchB = firstMatched(b);
    b.pool.accept(pool, a.clientId!);

    const [ra, rb] = await Promise.all([matchA, matchB]);
    expect(ra.session).toBe(rb.session);
  });

  it("reject flow: rejecting notifies the proposer and leaves both in the pool", async () => {
    const pool = uniquePool();
    const a = await track();
    const b = await track();

    await a.pool.enter(pool, { groupSize: 2, mode: "propose", create: true });
    await b.pool.enter(pool, { groupSize: 2, mode: "propose", create: true });
    await waitFor(() => memberIds(a.pool.members$.value).includes(b.clientId!));

    let aMatched = false;
    let bMatched = false;
    a.pool.matched$.subscribe(() => (aMatched = true));
    b.pool.matched$.subscribe(() => (bMatched = true));

    const proposal = firstProposal(b);
    const rejected = firstClaimRejected(a);
    a.pool.claim(pool, b.clientId!);
    await proposal;
    b.pool.reject(pool, a.clientId!);

    const rej = await rejected;
    expect(rej.target).toBe(b.clientId);

    // Neither matched, and both remain pool members.
    await delay(SHORT_TIMEOUT);
    expect(aMatched).toBe(false);
    expect(bMatched).toBe(false);
    expect(memberIds(a.pool.members$.value)).toContain(b.clientId);
    expect(memberIds(b.pool.members$.value)).toContain(a.clientId);
  });
});

describe("SDK: pool delegated mode", () => {
  const { track, cleanup } = poolClients();
  afterEach(cleanup);

  it("matchmaker assigns: member events reach only the matchmaker, and assign matches", async () => {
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

    // Only the matchmaker sees the two members join; regular members see nobody.
    expect(await waitFor(() => memberIds(mm.pool.members$.value).length === 2)).toBe(true);
    expect(memberIds(mm.pool.members$.value).sort()).toEqual([a.clientId, b.clientId].sort());
    expect(a.pool.members$.value).toEqual([]);
    expect(b.pool.members$.value).toEqual([]);

    const matchA = firstMatched(a);
    const matchB = firstMatched(b);
    const assigned = await mm.pool.assign(pool, [[a.clientId!, b.clientId!]]);

    // The matchmaker's assign response is the pool.assigned acknowledgement.
    const matched = assigned.payload?.matched as Array<{ group: string[]; session: string }>;
    expect(matched).toBeInstanceOf(Array);
    expect(matched[0].session.length).toBeGreaterThan(0);
    expect(matched[0].group).toEqual(expect.arrayContaining([a.clientId, b.clientId]));

    const [ra, rb] = await Promise.all([matchA, matchB]);
    expect(ra.session).toBe(rb.session);
  });
});
