import { describe, it, expect, afterEach } from "vitest";
import { createClient, uniqueSession } from "./setup.js";
import type { StarfishClient } from "../src/index.js";
import type { StarfishFrame } from "../src/index.js";

// End-to-end conformance for synchronized scheduled delivery / timed cues
// (spec §22.3), exercised through the public SDK API against a running server.
// A cue carries `header.execAt` (a server-time ms); the server forwards it
// immediately and each receiver holds it locally until its synced
// `clock.now() >= execAt`, so the cue surfaces simultaneously across clients
// despite differing latency. These tests drive the SDK's Clock +
// ScheduledDelivery over the wire — the behavior the raw-protocol suite
// (tests/integration/src/scheduled-delivery.test.ts) cannot observe because it
// has no client-side clock.
//
// Cross-SDK coverage gap: receiver-side scheduling is verified end-to-end here
// only for the TypeScript reference SDK. The Python, Go, Swift, and JVM SDKs
// implement the same ScheduledDelivery/Clock logic and are covered by their own
// unit tests, but none has an equivalent SDK integration test yet — a known gap
// to close when those suites grow a multi-client harness.
describe("SDK: scheduled delivery (§22.3)", () => {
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

  // Lead time from "now" to a scheduled cue's execAt. Comfortably larger than
  // localhost propagation + the tolerances below, so the frame always arrives
  // before execAt and the hold-until-execAt window is real.
  const LEAD_MS = 500;
  // How close a receiver's surface time must land to execAt (server clock).
  const TOL_MS = 200;
  // How close the two receivers must surface to each other (wall clock).
  const SKEW_MS = 150;

  // Records when a cue surfaces: `server` is the receiver's synced clock reading
  // at surface time (compared against execAt), `wall` is local wall-clock time
  // (compared across receivers for simultaneity).
  interface Surface {
    server: number;
    wall: number;
    frame: StarfishFrame;
  }

  // Subscribe `receiver` to `topic` and return `{ next }`, a promise that
  // resolves when the next message surfaces. Awaits the subscribe confirmation
  // (the SDK wires the callback only once the server acks), so the promise is
  // armed before the caller publishes. The promise is wrapped in an object so
  // awaiting armTopic() doesn't flatten (and thus block on) `next` itself.
  const armTopic = async (
    receiver: StarfishClient,
    topic: string,
  ): Promise<{ next: Promise<Surface> }> => {
    let resolve!: (s: Surface) => void;
    const next = new Promise<Surface>((r) => (resolve = r));
    await receiver.topics.subscribe(topic, (frame) => {
      resolve({ server: receiver.clock.now(), wall: Date.now(), frame });
    });
    return { next };
  };

  // Resolve when the next broadcast surfaces on `receiver`.
  const armBroadcast = (receiver: StarfishClient): Promise<Surface> =>
    new Promise<Surface>((resolve) => {
      const unsub = receiver
        .events$({ resource: "session", method: "broadcast" })
        .subscribe((frame) => {
          unsub();
          resolve({ server: receiver.clock.now(), wall: Date.now(), frame });
        });
    });

  it("fires a synchronized topic cue simultaneously across receivers", async () => {
    const session = uniqueSession();
    const topic = "cues";

    const sender = track("sender");
    await sender.connect();
    await sender.join(session, { create: true });

    const r1 = track("r1");
    const r2 = track("r2");
    await Promise.all([r1.connect(), r2.connect()]);
    await Promise.all([r1.join(session, { create: true }), r2.join(session, { create: true })]);
    await Promise.all([r1.clock.sync(), r2.clock.sync()]);

    const [armed1, armed2] = await Promise.all([armTopic(r1, topic), armTopic(r2, topic)]);

    const execAt = r1.clock.now() + LEAD_MS;
    sender.topics.publish(topic, { cue: "blackout" }, { execAt });

    const [s1, s2] = await Promise.all([armed1.next, armed2.next]);

    // Payload delivered intact to both receivers.
    expect(s1.frame.payload).toEqual({ cue: "blackout" });
    expect(s2.frame.payload).toEqual({ cue: "blackout" });

    // Each receiver surfaces at its synced server time ≈ execAt (held locally,
    // not fired on arrival — arrival was ~LEAD_MS earlier).
    expect(Math.abs(s1.server - execAt)).toBeLessThan(TOL_MS);
    expect(Math.abs(s2.server - execAt)).toBeLessThan(TOL_MS);

    // ...and simultaneously with each other.
    expect(Math.abs(s1.wall - s2.wall)).toBeLessThan(SKEW_MS);
  });

  it("fires a synchronized broadcast cue simultaneously across receivers", async () => {
    const session = uniqueSession();

    const sender = track("sender");
    await sender.connect();
    await sender.join(session, { create: true });

    const r1 = track("r1");
    const r2 = track("r2");
    await Promise.all([r1.connect(), r2.connect()]);
    await Promise.all([r1.join(session, { create: true }), r2.join(session, { create: true })]);
    await Promise.all([r1.clock.sync(), r2.clock.sync()]);

    const surfaced1 = armBroadcast(r1);
    const surfaced2 = armBroadcast(r2);

    const execAt = r1.clock.now() + LEAD_MS;
    sender.messaging.broadcast({ cue: "start" }, { execAt });

    const [s1, s2] = await Promise.all([surfaced1, surfaced2]);

    expect(s1.frame.payload).toEqual({ cue: "start" });
    expect(s2.frame.payload).toEqual({ cue: "start" });
    expect(Math.abs(s1.server - execAt)).toBeLessThan(TOL_MS);
    expect(Math.abs(s2.server - execAt)).toBeLessThan(TOL_MS);
    expect(Math.abs(s1.wall - s2.wall)).toBeLessThan(SKEW_MS);
  });

  it("surfaces a past-execAt cue immediately (fire-on-arrival)", async () => {
    const session = uniqueSession();
    const topic = "late";

    const sender = track("sender");
    await sender.connect();
    await sender.join(session, { create: true });

    const receiver = track("receiver");
    await receiver.connect();
    await receiver.join(session, { create: true });
    await receiver.clock.sync();

    const { next } = await armTopic(receiver, topic);

    // execAt already in the past: must not be held.
    const sentAt = Date.now();
    sender.topics.publish(topic, { cue: "now" }, { execAt: receiver.clock.now() - 1000 });

    const s = await next;
    // Surfaced on arrival, not after any lead.
    expect(s.wall - sentAt).toBeLessThan(LEAD_MS);
    expect(s.frame.payload).toEqual({ cue: "now" });
  });

  it("an unsynced receiver surfaces on arrival rather than buffering", async () => {
    const session = uniqueSession();
    const topic = "cues";

    const sender = track("sender");
    await sender.connect();
    await sender.join(session, { create: true });

    // This receiver never calls clock.sync(), so it has no synced clock.
    const receiver = track("unsynced");
    await receiver.connect();
    await receiver.join(session, { create: true });
    expect(receiver.clock.synchronized).toBe(false);

    const { next } = await armTopic(receiver, topic);

    // A far-future execAt would be held for 2s by a synced client; the unsynced
    // client cannot interpret it and must surface on arrival instead.
    const sentAt = Date.now();
    sender.topics.publish(topic, { cue: "go" }, { execAt: Date.now() + 2000 });

    const s = await next;
    expect(s.wall - sentAt).toBeLessThan(LEAD_MS);
    expect(s.frame.payload).toEqual({ cue: "go" });
  });
});
