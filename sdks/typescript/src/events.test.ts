import { describe, it, expect, vi } from "vitest";
import { Events } from "./events.js";
import type { EventStream } from "./emitter.js";
import type { StarfishFrame } from "./types.js";

/** Peek at the Events parent stream's private listener set for leak assertions. */
function parentListenerCount(events: Events): number {
  const stream = (events as unknown as { stream: EventStream<unknown> }).stream;
  return (stream as unknown as { listeners: Set<unknown> }).listeners.size;
}

function frame(header: Partial<StarfishFrame["header"]>): StarfishFrame {
  return { header: { id: "e", kind: "event", ...header } } as StarfishFrame;
}

describe("Events", () => {
  it("events$() with no filter returns the shared parent stream", () => {
    const events = new Events();
    expect(events.events$()).toBe(events.events$());
  });

  describe("events$(filter)", () => {
    it("returns the same stream for an equivalent filter (memoized identity)", () => {
      const events = new Events();
      const a = events.events$({ resource: "topic", method: "publish" });
      const b = events.events$({ method: "publish", resource: "topic" });
      expect(a).toBe(b);
    });

    it("returns distinct streams for distinct filters", () => {
      const events = new Events();
      expect(events.events$({ resource: "topic" })).not.toBe(events.events$({ resource: "data" }));
    });

    it("does not accumulate listeners on the parent across repeated calls", () => {
      const events = new Events();
      const before = parentListenerCount(events);

      for (let i = 0; i < 50; i++) {
        events.events$({ resource: "topic", method: "publish" });
      }

      // One bridge listener for the single distinct filter, regardless of call count.
      expect(parentListenerCount(events)).toBe(before + 1);
    });

    it("adds one bridge listener per distinct filter", () => {
      const events = new Events();
      const before = parentListenerCount(events);

      events.events$({ resource: "topic" });
      events.events$({ resource: "data" });
      events.events$({ resource: "topic" });

      expect(parentListenerCount(events)).toBe(before + 2);
    });

    it("still delivers only matching frames after memoization", () => {
      const events = new Events();
      const received = vi.fn();
      events.events$({ resource: "topic", method: "publish" }).subscribe(received);

      events.dispatch(frame({ resource: "topic", method: "publish" }));
      events.dispatch(frame({ resource: "topic", method: "subscribe" }));
      events.dispatch(frame({ resource: "data", method: "publish" }));

      expect(received).toHaveBeenCalledTimes(1);
    });

    it("delivers each frame once even when the accessor was called repeatedly", () => {
      const events = new Events();
      const received = vi.fn();
      events.events$({ from: "alice" });
      events.events$({ from: "alice" });
      events.events$({ from: "alice" }).subscribe(received);

      events.dispatch(frame({ from: "alice" }));

      expect(received).toHaveBeenCalledTimes(1);
    });
  });
});
