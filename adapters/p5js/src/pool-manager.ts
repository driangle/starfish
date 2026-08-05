import type { StarfishClient, Unsubscribe } from "@driangle/starfish-client";
import type { PoolOptions, PolicyPoolOptions, PoolMatchCallback } from "./types.js";

/**
 * Tracks pool membership and its match subscriptions, keyed by pool name.
 *
 * Two entry paths funnel through the same `enter` core:
 * - `join` — legacy ad-hoc entry (client-named pool + config), valid only in
 *   implicit / non-lockdown Projects.
 * - `joinByPolicy` — policy-based entry, where the declared policy name *is* the
 *   pool name (§7.3), so the same name-keyed bookkeeping applies.
 *
 * Each pool owns exactly one `matched$` subscription. `leave` tears that
 * subscription down and entry refuses double-entry, so a left pool stops firing
 * `onMatch` and a re-join never issues a duplicate `enter` or stacks a second
 * callback (adapter review C1).
 */
export class PoolManager {
  private subscriptions = new Map<string, Unsubscribe | null>();

  constructor(private readonly getClient: () => StarfishClient) {}

  /** Legacy ad-hoc entry: client-named pool + config (implicit / non-lockdown). */
  async join(pool: string, options: PoolOptions, onMatch: PoolMatchCallback): Promise<void> {
    // The adapter names participant metadata `attributes`; the SDK unifies it as
    // `meta`. Map at the boundary, keeping the SDK payload free of undefined keys.
    const { groupSize = 2, mode = "auto", attributes, ...rest } = options;
    await this.enter(
      pool,
      () =>
        this.getClient().pool.enter(pool, {
          create: true,
          groupSize,
          mode,
          ...rest,
          ...(attributes !== undefined && { meta: attributes }),
        }),
      onMatch,
    );
  }

  /** Policy-based entry: the declared policy name doubles as the pool name. */
  async joinByPolicy(
    policy: string,
    options: PolicyPoolOptions,
    onMatch: PoolMatchCallback,
  ): Promise<void> {
    await this.enter(
      policy,
      () => this.getClient().pool.enter({ policy, meta: options.attributes }),
      onMatch,
    );
  }

  private async enter(
    pool: string,
    enterFn: () => Promise<unknown>,
    onMatch: PoolMatchCallback,
  ): Promise<void> {
    if (this.subscriptions.has(pool)) return;
    this.subscriptions.set(pool, null); // reserve the slot synchronously

    try {
      await enterFn();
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
