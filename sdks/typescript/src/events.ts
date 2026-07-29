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
      filtered = new EventStream<StarfishFrame>();
      this.filteredStreams.set(key, filtered);
      // One bridge subscription per distinct filter, created lazily and kept
      // for the lifetime of the memoized stream — so repeated calls with the
      // same filter don't accumulate listeners on the parent stream.
      this.stream.subscribe((frame) => {
        if (filter.resource && frame.header.resource !== filter.resource) return;
        if (filter.method && frame.header.method !== filter.method) return;
        if (filter.topic && frame.header.topic !== filter.topic) return;
        if (filter.from && frame.header.from !== filter.from) return;
        filtered!.emit(frame);
      });
    }

    return filtered;
  }

  subscribe(callback: (frame: StarfishFrame) => void): Unsubscribe {
    return this.stream.subscribe(callback);
  }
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
