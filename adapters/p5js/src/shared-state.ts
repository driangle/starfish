import type { StateResult, Unsubscribe } from "@driangle/starfish-client";

type SharedWatcher = (value: unknown) => void;

/** The subset of the SDK client that shared-state tracking needs. */
export interface SharedStateClient {
  state: {
    get(options: { key: string; scope: "self" | "session" }): Promise<StateResult>;
    keyChanges$(key: string): { subscribe(cb: (result: StateResult) => void): Unsubscribe };
    changes$: { subscribe(cb: (result: StateResult) => void): Unsubscribe };
  };
}

/**
 * Session-scoped shared key/value store with lazy hydration.
 *
 * The cache starts empty on join and is filled by future `changes$` events. To
 * also surface state that existed *before* this peer joined, reads and watches
 * pull the current server value into the cache on demand (adapter review C3).
 * Both `get` and `watch` share this one cache, so they agree for the same key.
 */
export class SharedState {
  private cache = new Map<string, unknown>();
  private hydrating = new Map<string, Promise<unknown>>();
  private pendingWatchers: Array<{ key: string; cb: SharedWatcher }> = [];
  private subscriptions: Unsubscribe[] = [];

  constructor(
    private readonly getClient: () => SharedStateClient,
    private readonly isConnected: () => boolean,
  ) {}

  /** Begin tracking change events and deliver any deferred initial values. */
  start(): void {
    this.subscriptions.push(
      this.getClient().state.changes$.subscribe((result) => {
        if (result.scope === "session") this.cache.set(result.key, result.value);
      }),
    );
    for (const { key, cb } of this.pendingWatchers) this.deliverInitial(key, cb);
    this.pendingWatchers = [];
  }

  /** Detach all subscriptions. */
  stop(): void {
    for (const unsub of this.subscriptions) unsub();
    this.subscriptions = [];
  }

  get(key: string): unknown {
    if (!this.cache.has(key)) {
      // Kick off a fetch so a later read (e.g. the next draw() frame) sees a
      // value that existed before this peer joined.
      void this.hydrate(key);
    }
    return this.cache.get(key);
  }

  watch(key: string, cb: SharedWatcher): Unsubscribe {
    const unsub = this.getClient()
      .state.keyChanges$(key)
      .subscribe((result) => {
        if (result.scope === "session") cb(result.value);
      });
    this.subscriptions.push(unsub);
    if (this.isConnected()) this.deliverInitial(key, cb);
    else this.pendingWatchers.push({ key, cb });

    return () => {
      unsub();
      const i = this.subscriptions.indexOf(unsub);
      if (i >= 0) this.subscriptions.splice(i, 1);
      this.pendingWatchers = this.pendingWatchers.filter((w) => w.cb !== cb);
    };
  }

  /** Deliver the value a key already holds server-side to a fresh watcher. */
  private deliverInitial(key: string, cb: SharedWatcher): void {
    this.hydrate(key).then((value) => {
      if (value !== undefined) cb(value);
    });
  }

  /**
   * Fetch a session key's current value into the cache once. Concurrent calls
   * share one request; a failed fetch is not cached so a later call can retry.
   */
  private hydrate(key: string): Promise<unknown> {
    if (this.cache.has(key)) return Promise.resolve(this.cache.get(key));
    if (!this.isConnected()) return Promise.resolve(undefined);
    const inFlight = this.hydrating.get(key);
    if (inFlight) return inFlight;

    const request = (async () => {
      try {
        const result = await this.getClient().state.get({ key, scope: "session" });
        if (result.value !== undefined && !this.cache.has(key)) {
          this.cache.set(key, result.value);
        }
      } catch {
        // Leave the key uncached; a subsequent read may retry.
      } finally {
        this.hydrating.delete(key);
      }
      return this.cache.get(key);
    })();

    this.hydrating.set(key, request);
    return request;
  }
}
