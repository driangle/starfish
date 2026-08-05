import { createClient, uniqueSession } from "./setup.js";
import type { StarfishClient, StarfishFrame } from "../src/index.js";
import type { PoolMatchedEvent, PoolMember } from "../src/pool-types.js";

// Shared fixtures and observation helpers for the pool integration suites.
//
// Two error-delivery shapes matter across these tests. Awaited ops (`enter`,
// `assign`) reject with a `StarfishError` whose `.code` is the server code.
// Fire-and-forget ops (`claim`, `accept`, `reject`, `leave`) are sent without
// waiting, so their error/ack replies surface only on the generic frame stream
// (`client.on`), never as a rejected promise — `nextPoolError` observes them
// there.

/** Negative-assertion window: how long to wait before concluding no event fired. */
export const SHORT_TIMEOUT = 700;

/** Shared client tracking + teardown, mirroring the other integration suites.
 * `track()` (no args) creates and connects a fresh client; `track(client)`
 * adopts an already-built client (used when a custom Project is needed). */
export function poolClients() {
  const clients: StarfishClient[] = [];

  async function track(): Promise<StarfishClient>;
  function track(client: StarfishClient): StarfishClient;
  function track(client?: StarfishClient): StarfishClient | Promise<StarfishClient> {
    if (client) {
      clients.push(client);
      return client;
    }
    const c = createClient("pool-test");
    clients.push(c);
    return c.connect().then(() => c);
  }

  async function cleanup(): Promise<void> {
    await Promise.all(clients.map((c) => c.disconnect()));
    clients.length = 0;
  }

  return { track, cleanup };
}

export function uniquePool(): string {
  return `pool-${uniqueSession()}`;
}

export function peerIds(peers: PoolMember[]): string[] {
  return peers.map((p) => p.id);
}

export function memberIds(members: PoolMember[]): string[] {
  return members.map((m) => m.id);
}

/** Resolves with the first `matched` event for a client. */
export function firstMatched(client: StarfishClient): Promise<PoolMatchedEvent> {
  return new Promise((resolve) => {
    const off = client.pool.matched$.subscribe((e) => {
      off();
      resolve(e);
    });
  });
}

/** Resolves with the first `proposal` event for a client. */
export function firstProposal(
  client: StarfishClient,
): Promise<{ pool: string; from: string; meta?: Record<string, unknown> }> {
  return new Promise((resolve) => {
    const off = client.pool.proposal$.subscribe((e) => {
      off();
      resolve(e);
    });
  });
}

/** Resolves with the first `claim-rejected` event for a client. */
export function firstClaimRejected(
  client: StarfishClient,
): Promise<{ pool: string; target: string }> {
  return new Promise((resolve) => {
    const off = client.pool.claimRejected$.subscribe((e) => {
      off();
      resolve(e);
    });
  });
}

/** Resolves with the next raw pool frame of a given event method. */
export function nextPoolFrame(client: StarfishClient, method: string): Promise<StarfishFrame> {
  return new Promise((resolve) => {
    const off = client.onFrame((f) => {
      if (f.header.resource === "pool" && f.header.method === method) {
        off();
        resolve(f);
      }
    });
  });
}

/** Resolves with the next pool response frame for a fire-and-forget op (e.g. a
 * mutual-mode "pending" claim ack), matched by method. */
export function nextPoolResponse(client: StarfishClient, method: string): Promise<StarfishFrame> {
  return new Promise((resolve) => {
    const off = client.onFrame((f) => {
      if (
        f.header.resource === "pool" &&
        f.header.method === method &&
        f.header.kind === "response"
      ) {
        off();
        resolve(f);
      }
    });
  });
}

/** Resolves with the error payload of the next pool error response. Fire-and-forget
 * ops surface failures here rather than as a rejected promise. */
export function nextPoolError(client: StarfishClient): Promise<{ code: string; message?: string }> {
  return new Promise((resolve) => {
    const off = client.onFrame((f) => {
      const error = (f.payload as { status?: string; error?: { code: string } })?.error;
      if (
        f.header.resource === "pool" &&
        (f.payload as { status?: string })?.status === "error" &&
        error
      ) {
        off();
        resolve(error);
      }
    });
  });
}

/** Collects the next `count` raw pool frames of a given event method. */
export function collectPoolFrames(
  client: StarfishClient,
  method: string,
  count: number,
): Promise<StarfishFrame[]> {
  const frames: StarfishFrame[] = [];
  return new Promise((resolve) => {
    const off = client.onFrame((f) => {
      if (f.header.resource === "pool" && f.header.method === method) {
        frames.push(f);
        if (frames.length >= count) {
          off();
          resolve(frames);
        }
      }
    });
  });
}

/** Live counter of raw pool frames of a given event method. */
export function countPoolFrames(client: StarfishClient, method: string): { count: number } {
  const counter = { count: 0 };
  client.onFrame((f) => {
    if (f.header.resource === "pool" && f.header.method === method) counter.count++;
  });
  return counter;
}

/** True if `predicate` becomes true within the timeout (polled). */
export async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await delay(25);
  }
  return predicate();
}

/** True when `promise` does NOT settle within the timeout (i.e. no event fired). */
export async function settledFalse(
  promise: Promise<unknown>,
  ms = SHORT_TIMEOUT,
): Promise<boolean> {
  return Promise.race([promise.then(() => false), delay(ms).then(() => true)]);
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
