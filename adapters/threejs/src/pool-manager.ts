import type { StarfishClient, Unsubscribe } from "@driangle/starfish-client";
import type { PoolOptions, PoolMatchCallback } from "./types.js";

/**
 * Tracks pool membership and its match subscriptions per pool.
 *
 * Each pool owns exactly one `matched$` subscription. `leave` tears that
 * subscription down and `join` refuses double-entry, so a left pool stops
 * firing `onMatch` and a re-join never issues a duplicate `enter` or stacks a
 * second callback (adapter review C1).
 */
export class PoolManager {
  private subscriptions = new Map<string, Unsubscribe | null>();

  constructor(private readonly getClient: () => StarfishClient) {}

  async join(pool: string, options: PoolOptions, onMatch: PoolMatchCallback): Promise<void> {
    if (this.subscriptions.has(pool)) return;
    this.subscriptions.set(pool, null); // reserve the slot synchronously

    try {
      const { groupSize = 2, mode = "auto", ...rest } = options;
      await this.getClient().pool.enter(pool, { create: true, groupSize, mode, ...rest });
    } catch (err) {
      this.subscriptions.delete(pool);
      throw err;
    }

    const unsub = this.getClient().pool.matched$.subscribe((event) => {
      if (event.pool === pool) {
        onMatch({
          pool: event.pool,
          peers: event.peers.map((p) => p.id),
          session: event.session,
        });
      }
    });

    // A concurrent leave during `enter` may have cleared the slot; if so, drop
    // the subscription immediately rather than leaking it.
    if (this.subscriptions.has(pool)) this.subscriptions.set(pool, unsub);
    else unsub();
  }

  leave(pool: string): void {
    this.subscriptions.get(pool)?.();
    this.subscriptions.delete(pool);
    this.getClient().pool.leave(pool);
  }

  /** Detach every pool's match subscription. */
  stop(): void {
    for (const unsub of this.subscriptions.values()) unsub?.();
    this.subscriptions.clear();
  }
}
