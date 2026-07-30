import type { Connection } from "./connection.js";
import { StarfishError } from "./types.js";
import { nextId } from "./id.js";

const DEFAULT_SAMPLE_COUNT = 5;

export class Clock {
  private connection: Connection;
  private _offset = 0;

  constructor(connection: Connection) {
    this.connection = connection;
  }

  get offset(): number {
    return this._offset;
  }

  now(): number {
    return Date.now() + this._offset;
  }

  async sync(samples = DEFAULT_SAMPLE_COUNT): Promise<number> {
    const offsets: number[] = [];

    for (let i = 0; i < samples; i++) {
      const t1 = Date.now();
      const response = await this.connection.sendAndWait({
        header: {
          id: nextId("clock"),
          resource: "clock",
          method: "sync",
          kind: "request",
          ts: t1,
        },
      });
      const t4 = Date.now();

      const serverTime = response.payload?.serverTime;
      // Accept a legitimate serverTime of 0; only reject a missing/non-numeric
      // value. `if (serverTime)` would silently drop a real 0 (M15).
      if (typeof serverTime === "number") {
        const rtt = t4 - t1;
        const estimatedServerTime = serverTime + rtt / 2;
        offsets.push(estimatedServerTime - t4);
      }
    }

    // No sample produced a server time: the sync failed outright. Throw rather
    // than silently returning a stale/zero offset that reads as a real 0 ms
    // sync — callers can then distinguish success from failure (M15).
    if (offsets.length === 0) {
      throw new StarfishError(
        "CLOCK_SYNC_FAILED",
        `Clock sync failed: no server time in ${samples} sample(s).`,
      );
    }

    offsets.sort((a, b) => a - b);
    this._offset = offsets[Math.floor(offsets.length / 2)];
    return this._offset;
  }

  /**
   * Schedule `callback` to run at `serverTime` (server clock). The offset is
   * captured at call time — a later `sync()` won't retime an already-scheduled
   * callback. A `serverTime` already in the past fires on the next tick (delay 0).
   */
  at(serverTime: number, callback: () => void): ReturnType<typeof setTimeout> {
    const localTime = serverTime - this._offset;
    const delay = Math.max(0, localTime - Date.now());
    return setTimeout(callback, delay);
  }
}
