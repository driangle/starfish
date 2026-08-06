/**
 * The SDK's two reactive primitives.
 *
 * `Observable<T>` is BehaviorSubject-like (holds a current `.value`); `EventStream<T>`
 * is Subject-like (fire-and-forget). The `$` naming convention is borrowed from RxJS,
 * but these are intentionally NOT RxJS — the surface is limited to `subscribe()`
 * (+ `value`/`set` on `Observable`), the combinators below (`map`/`filter`/
 * `combineLatest`/…), and the two never `complete`/`error`.
 *
 * The shared contracts and multicast machinery live in reactive.ts. For why the SDK
 * stays lightweight instead of depending on RxJS — and a tiny adapter to bridge these
 * into real RxJS Observables — see docs/adr/0001-lightweight-reactive-primitives.md.
 */
import { Multicast, DerivedObservable } from "./reactive.js";
import type { ReadonlyObservable, Subscribable, Unsubscribe } from "./reactive.js";

export type { ReadonlyObservable, Subscribable, Unsubscribe } from "./reactive.js";

export class Observable<T> extends Multicast<T> implements ReadonlyObservable<T> {
  private current: T;

  constructor(initial: T) {
    super();
    this.current = initial;
  }

  get value(): T {
    return this.current;
  }

  set(value: T): void {
    this.current = value;
    this.deliver(value);
  }

  /** Derive an observable whose value is `project` applied to this one's. */
  map<U>(project: (value: T) => U): ReadonlyObservable<U> {
    return new DerivedObservable<U>(
      () => project(this.value),
      (emit) => this.subscribe((value) => emit(project(value))),
    );
  }

  /**
   * Derive an observable that only notifies for values passing `predicate`. Its
   * `.value` is the source's current value when that passes, otherwise the most
   * recent value that did (seeded with the source's value at creation) — an
   * observable always has *a* value, even before a passing one arrives.
   */
  filter(predicate: (value: T) => boolean): ReadonlyObservable<T> {
    let lastPassing = this.value;
    return new DerivedObservable<T>(
      () => {
        const value = this.value;
        return predicate(value) ? value : lastPassing;
      },
      (emit) =>
        this.subscribe((value) => {
          if (predicate(value)) {
            lastPassing = value;
            emit(value);
          }
        }),
    );
  }

  /** View this observable's changes as a fire-and-forget {@link EventStream}. */
  asStream(): EventStream<T> {
    return new EventStream<T>((emit) => this.subscribe(emit));
  }

  /**
   * Combine the latest values of several observables into a tuple that updates
   * whenever any source changes. Lazy and reference-counted like the instance
   * combinators.
   */
  static combineLatest<T extends readonly unknown[]>(sources: {
    [K in keyof T]: ReadonlyObservable<T[K]>;
  }): ReadonlyObservable<T> {
    const snapshot = () => sources.map((source) => source.value) as unknown as T;
    return new DerivedObservable<T>(snapshot, (emit) => {
      const unsubscribes = sources.map((source) => source.subscribe(() => emit(snapshot())));
      return () => {
        for (const unsubscribe of unsubscribes) unsubscribe();
      };
    });
  }
}

export class EventStream<T> extends Multicast<T> {
  /**
   * @param connectSource — internal: passed by combinators to bind a derived
   * stream to its source. Construct root streams with no arguments.
   */
  constructor(connectSource?: (emit: (value: T) => void) => Unsubscribe) {
    super(connectSource);
  }

  emit(value: T): void {
    this.deliver(value);
  }

  /** Derive a stream that emits `project` applied to each value. */
  map<U>(project: (value: T) => U): EventStream<U> {
    return new EventStream<U>((emit) => this.subscribe((value) => emit(project(value))));
  }

  /** Derive a stream that emits only values passing `predicate`. */
  filter(predicate: (value: T) => boolean): EventStream<T> {
    return new EventStream<T>((emit) =>
      this.subscribe((value) => {
        if (predicate(value)) emit(value);
      }),
    );
  }

  /**
   * View this stream as a stateful {@link ReadonlyObservable} seeded with
   * `initial`, holding the most recent emitted value. Because the binding is
   * lazy, values emitted while nothing is subscribed are not observed — the held
   * value reflects emissions seen while the view has subscribers.
   */
  hold(initial: T): ReadonlyObservable<T> {
    let current = initial;
    return new DerivedObservable<T>(
      () => current,
      (emit) =>
        this.subscribe((value) => {
          current = value;
          emit(value);
        }),
    );
  }
}
