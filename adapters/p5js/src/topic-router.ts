import type { StarfishFrame, Unsubscribe } from "@driangle/starfish-client";

type TopicCallback = (payload: unknown, from: string) => void;

/** The subset of the SDK client that topic routing needs. */
export interface TopicClient {
  topics: {
    subscribe(topic: string, callback?: (frame: StarfishFrame) => void): Promise<unknown>;
    unsubscribe(topic: string): Promise<void>;
    topic$(topic: string): { subscribe(cb: (frame: StarfishFrame) => void): Unsubscribe };
  };
}

interface TopicEntry {
  callbacks: Set<TopicCallback>;
  unsub: Unsubscribe | null;
}

/**
 * Fans topic frames out to per-topic callbacks over a single SDK subscription.
 *
 * Each topic is subscribed at the SDK level exactly once no matter how many
 * callbacks register, so a topic never double-delivers, and every `on` hands
 * back an `Unsubscribe` that detaches just that callback — tearing down the SDK
 * subscription when the last callback for a topic leaves (adapter review I3).
 * Callbacks registered before `start()` are buffered and attached on connect.
 */
export class TopicRouter {
  private readonly entries = new Map<string, TopicEntry>();
  private pending: Array<{ topic: string; cb: TopicCallback }> = [];
  private started = false;

  constructor(private readonly getClient: () => TopicClient) {}

  on(topic: string, cb: TopicCallback): Unsubscribe {
    if (!this.started) {
      const entry = { topic, cb };
      this.pending.push(entry);
      return () => {
        const i = this.pending.indexOf(entry);
        if (i >= 0) this.pending.splice(i, 1);
      };
    }
    return this.subscribe(topic, cb);
  }

  /** Attach buffered subscriptions once the client is connected. */
  start(): void {
    this.started = true;
    const pending = this.pending;
    this.pending = [];
    for (const { topic, cb } of pending) this.subscribe(topic, cb);
  }

  /** Detach every topic subscription and drop buffered callbacks. */
  stop(): void {
    for (const entry of this.entries.values()) entry.unsub?.();
    this.entries.clear();
    this.pending = [];
    this.started = false;
  }

  private subscribe(topic: string, cb: TopicCallback): Unsubscribe {
    let entry = this.entries.get(topic);
    if (!entry) {
      entry = { callbacks: new Set(), unsub: null };
      this.entries.set(topic, entry);
      void this.getClient().topics.subscribe(topic);
      const current = entry;
      current.unsub = this.getClient()
        .topics.topic$(topic)
        .subscribe((frame) => {
          const from = frame.header.from ?? "";
          for (const callback of current.callbacks) callback(frame.payload, from);
        });
    }
    entry.callbacks.add(cb);
    return () => this.remove(topic, cb);
  }

  private remove(topic: string, cb: TopicCallback): void {
    const entry = this.entries.get(topic);
    if (!entry) return;
    entry.callbacks.delete(cb);
    if (entry.callbacks.size === 0) {
      entry.unsub?.();
      this.entries.delete(topic);
      void this.getClient().topics.unsubscribe(topic);
    }
  }
}
