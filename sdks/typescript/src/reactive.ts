/**
 * Reactive contracts and the shared multicast machinery behind the SDK's two
 * primitives (`Observable`, `EventStream` in emitter.ts).
 *
 * These are intentionally NOT RxJS — the surface is limited to `subscribe()`
 * (+ `value` on observables), a handful of combinators, and streams never
 * `complete`/`error`. See docs/adr/0001-lightweight-reactive-primitives.md.
 */
export type Unsubscribe = () => void;

/**
 * The minimal read contract shared by both primitives: subscribe to values and
 * get an {@link Unsubscribe} back. Consumers can write stream-generic helpers
 * against this instead of a concrete class.
 */
export interface Subscribable<T> {
  subscribe(callback: (value: T) => void): Unsubscribe;
}

/**
 * The read-only public view of an `Observable`: subscribers can read the current
 * `value` and `subscribe` to changes, but cannot mutate it. Public SDK state
 * (`connectionState$`, `peers$`, `presence$`, `members$`, …) is exposed through this
 * type so consumers can't `set()` internal state and desync the client.
 */
export interface ReadonlyObservable<T> extends Subscribable<T> {
  readonly value: T;
}

/**
 * Shared listener bookkeeping for both primitives.
 *
 * Root streams (created directly) just multicast to their listeners. Derived
 * streams (from `map`/`filter`/…) additionally bind to an upstream source
 * **lazily and reference-counted**: they subscribe to the source on their first
 * subscriber and tear that subscription down when their last subscriber leaves.
 * This is what keeps combinators leak-free — a derived stream never holds a
 * dangling subscription on its source (the root cause of the historical
 * `messagesFrom$`/`events$` leak).
 */
export abstract class Multicast<T> implements Subscribable<T> {
  private listeners = new Set<(value: T) => void>();
  private sourceTeardown: Unsubscribe | null = null;

  /**
   * @param connectSource — for derived streams, attaches to the upstream source
   * (delivering into `emit`) and returns its teardown. Undefined for root streams.
   */
  protected constructor(
    private readonly connectSource?: (emit: (value: T) => void) => Unsubscribe,
  ) {}

  /** Fan a value out to all current listeners. */
  protected deliver(value: T): void {
    for (const listener of this.listeners) {
      listener(value);
    }
  }

  subscribe(callback: (value: T) => void): Unsubscribe {
    const wasIdle = this.listeners.size === 0;
    this.listeners.add(callback);
    if (wasIdle && this.connectSource) {
      this.sourceTeardown = this.connectSource((value) => this.deliver(value));
    }
    return () => {
      if (!this.listeners.delete(callback)) return;
      if (this.listeners.size === 0 && this.sourceTeardown) {
        this.sourceTeardown();
        this.sourceTeardown = null;
      }
    };
  }
}

/**
 * A {@link ReadonlyObservable} derived from one or more sources. Its `.value` is
 * computed on read (`read`) so it is always fresh without holding a subscription;
 * change notifications flow through the lazy, reference-counted source binding.
 */
export class DerivedObservable<T> extends Multicast<T> implements ReadonlyObservable<T> {
  constructor(
    private readonly read: () => T,
    connect: (emit: (value: T) => void) => Unsubscribe,
  ) {
    super(connect);
  }

  get value(): T {
    return this.read();
  }
}
