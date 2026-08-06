import { describe, it, expect, vi } from "vitest";
import { Observable, EventStream } from "./emitter.js";

describe("Observable", () => {
  it("holds an initial value", () => {
    const obs = new Observable(42);
    expect(obs.value).toBe(42);
  });

  it("notifies subscribers on set", () => {
    const obs = new Observable(0);
    const callback = vi.fn();
    obs.subscribe(callback);

    obs.set(1);
    expect(callback).toHaveBeenCalledWith(1);

    obs.set(2);
    expect(callback).toHaveBeenCalledWith(2);
    expect(callback).toHaveBeenCalledTimes(2);
  });

  it("updates current value on set", () => {
    const obs = new Observable("a");
    obs.set("b");
    expect(obs.value).toBe("b");
  });

  it("supports unsubscribe", () => {
    const obs = new Observable(0);
    const callback = vi.fn();
    const unsub = obs.subscribe(callback);

    obs.set(1);
    expect(callback).toHaveBeenCalledTimes(1);

    unsub();
    obs.set(2);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("supports multiple subscribers", () => {
    const obs = new Observable(0);
    const cb1 = vi.fn();
    const cb2 = vi.fn();
    obs.subscribe(cb1);
    obs.subscribe(cb2);

    obs.set(5);
    expect(cb1).toHaveBeenCalledWith(5);
    expect(cb2).toHaveBeenCalledWith(5);
  });
});

describe("EventStream", () => {
  it("emits values to subscribers", () => {
    const stream = new EventStream<string>();
    const callback = vi.fn();
    stream.subscribe(callback);

    stream.emit("hello");
    expect(callback).toHaveBeenCalledWith("hello");
  });

  it("supports unsubscribe", () => {
    const stream = new EventStream<number>();
    const callback = vi.fn();
    const unsub = stream.subscribe(callback);

    stream.emit(1);
    unsub();
    stream.emit(2);

    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith(1);
  });

  it("handles multiple subscribers", () => {
    const stream = new EventStream<number>();
    const cb1 = vi.fn();
    const cb2 = vi.fn();
    stream.subscribe(cb1);
    stream.subscribe(cb2);

    stream.emit(42);
    expect(cb1).toHaveBeenCalledWith(42);
    expect(cb2).toHaveBeenCalledWith(42);
  });
});

/** Peek at a stream's private listener set to assert upstream teardown. */
function listenerCount(stream: unknown): number {
  return (stream as { listeners: Set<unknown> }).listeners.size;
}

describe("EventStream combinators", () => {
  it("map transforms emitted values", () => {
    const source = new EventStream<number>();
    const cb = vi.fn();
    source.map((n) => n * 2).subscribe(cb);

    source.emit(3);
    expect(cb).toHaveBeenCalledWith(6);
  });

  it("filter drops values failing the predicate", () => {
    const source = new EventStream<number>();
    const cb = vi.fn();
    source.filter((n) => n % 2 === 0).subscribe(cb);

    source.emit(1);
    source.emit(2);
    source.emit(3);
    source.emit(4);

    expect(cb.mock.calls).toEqual([[2], [4]]);
  });

  it("chains operators", () => {
    const source = new EventStream<number>();
    const cb = vi.fn();
    source
      .filter((n) => n > 0)
      .map((n) => n * 10)
      .subscribe(cb);

    source.emit(-1);
    source.emit(2);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(20);
  });

  it("binds to the source lazily (no upstream listener before subscription)", () => {
    const source = new EventStream<number>();
    const derived = source.map((n) => n);
    expect(listenerCount(source)).toBe(0);

    derived.subscribe(() => {});
    expect(listenerCount(source)).toBe(1);
  });

  it("tears the source subscription down when the last subscriber leaves", () => {
    const source = new EventStream<number>();
    const derived = source.filter(() => true);

    const unsubA = derived.subscribe(() => {});
    const unsubB = derived.subscribe(() => {});
    expect(listenerCount(source)).toBe(1); // shared upstream listener

    unsubA();
    expect(listenerCount(source)).toBe(1); // still one subscriber
    unsubB();
    expect(listenerCount(source)).toBe(0); // released
  });

  it("propagates teardown through a chain of operators", () => {
    const source = new EventStream<number>();
    const unsub = source
      .filter((n) => n > 0)
      .map((n) => n * 2)
      .subscribe(() => {});

    expect(listenerCount(source)).toBe(1);
    unsub();
    expect(listenerCount(source)).toBe(0);
  });

  it("re-binds to the source when subscribed again after going idle", () => {
    const source = new EventStream<number>();
    const derived = source.map((n) => n);
    const cb = vi.fn();

    derived.subscribe(cb)();
    expect(listenerCount(source)).toBe(0);

    derived.subscribe(cb);
    source.emit(5);
    expect(cb).toHaveBeenCalledWith(5);
  });

  it("hold exposes the latest emitted value as an observable", () => {
    const source = new EventStream<number>();
    const held = source.hold(0);
    held.subscribe(() => {});

    expect(held.value).toBe(0);
    source.emit(7);
    expect(held.value).toBe(7);
  });
});

describe("Observable combinators", () => {
  it("map derives a value that stays fresh on read", () => {
    const source = new Observable(2);
    const doubled = source.map((n) => n * 2);
    expect(doubled.value).toBe(4);

    source.set(5);
    expect(doubled.value).toBe(10);
  });

  it("map notifies subscribers on change", () => {
    const source = new Observable(1);
    const cb = vi.fn();
    source.map((n) => n + 1).subscribe(cb);

    source.set(10);
    expect(cb).toHaveBeenCalledWith(11);
  });

  it("filter only notifies for passing values but always has a value", () => {
    const source = new Observable(1);
    const evens = source.filter((n) => n % 2 === 0);
    const cb = vi.fn();
    evens.subscribe(cb);

    // Seeded with the source's current value even though it fails the predicate.
    expect(evens.value).toBe(1);

    source.set(3);
    expect(cb).not.toHaveBeenCalled();
    expect(evens.value).toBe(1); // last passing (none yet) → seed

    source.set(4);
    expect(cb).toHaveBeenCalledWith(4);
    expect(evens.value).toBe(4);
  });

  it("asStream views changes as fire-and-forget events", () => {
    const source = new Observable(0);
    const cb = vi.fn();
    source.asStream().subscribe(cb);

    source.set(1);
    source.set(2);
    expect(cb.mock.calls).toEqual([[1], [2]]);
  });

  it("binds observable combinators lazily and tears them down", () => {
    const source = new Observable(0);
    const unsub = source.map((n) => n).subscribe(() => {});
    expect(listenerCount(source)).toBe(1);
    unsub();
    expect(listenerCount(source)).toBe(0);
  });

  describe("combineLatest", () => {
    it("combines current values into a tuple", () => {
      const a = new Observable(1);
      const b = new Observable("x");
      const combined = Observable.combineLatest([a, b]);
      expect(combined.value).toEqual([1, "x"]);
    });

    it("emits a fresh tuple when any source changes", () => {
      const a = new Observable(1);
      const b = new Observable(2);
      const combined = Observable.combineLatest([a, b]);
      const cb = vi.fn();
      combined.subscribe(cb);

      a.set(10);
      expect(cb).toHaveBeenLastCalledWith([10, 2]);
      b.set(20);
      expect(cb).toHaveBeenLastCalledWith([10, 20]);
    });

    it("tears down all source subscriptions when unsubscribed", () => {
      const a = new Observable(1);
      const b = new Observable(2);
      const unsub = Observable.combineLatest([a, b]).subscribe(() => {});
      expect(listenerCount(a)).toBe(1);
      expect(listenerCount(b)).toBe(1);

      unsub();
      expect(listenerCount(a)).toBe(0);
      expect(listenerCount(b)).toBe(0);
    });
  });
});
