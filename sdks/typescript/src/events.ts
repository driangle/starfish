import type { StarfishFrame, EventFilter } from "./types.js";
import { EventStream, type Unsubscribe } from "./emitter.js";

export class Events {
  private stream = new EventStream<StarfishFrame>();
  private filteredStreams = new Map<string, EventStream<StarfishFrame>>();

  dispatch(frame: StarfishFrame): void {
    this.stream.emit(frame);
  }

  events$(filter?: EventFilter): EventStream<StarfishFrame> {
    if (!filter) return this.stream;

    const key = filterKey(filter);
    let filtered = this.filteredStreams.get(key);
    if (!filtered) {
      // Memoize per distinct filter for stable identity. `.filter()` binds to
      // the parent stream lazily and reference-counted, so subscribers sharing
      // a filter share one upstream listener, torn down when the last leaves.
      filtered = this.stream.filter((frame) => matchesFilter(frame, filter));
      this.filteredStreams.set(key, filtered);
    }

    return filtered;
  }

  subscribe(callback: (frame: StarfishFrame) => void): Unsubscribe {
    return this.stream.subscribe(callback);
  }
}

/** True if `frame` satisfies every field present on `filter`. */
function matchesFilter(frame: StarfishFrame, filter: EventFilter): boolean {
  if (filter.resource && frame.header.resource !== filter.resource) return false;
  if (filter.method && frame.header.method !== filter.method) return false;
  if (filter.topic && frame.header.topic !== filter.topic) return false;
  if (filter.from && frame.header.from !== filter.from) return false;
  return true;
}

/**
 * Builds a stable, order-independent cache key for an EventFilter so that two
 * equivalent filters (`{ resource, method }` vs `{ method, resource }`) map to
 * the same memoized stream. `\x00` cannot appear in the string field values, so
 * it is a safe delimiter.
 */
function filterKey(filter: EventFilter): string {
  return [filter.resource, filter.method, filter.topic, filter.from]
    .map((part) => part ?? "")
    .join("\x00");
}
