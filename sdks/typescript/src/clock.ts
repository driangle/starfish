import type { Connection } from "./connection.js";
import { StarfishError } from "./types.js";
import type { Unsubscribe } from "./emitter.js";
import { nextId } from "./id.js";

const MIN_SAMPLE_COUNT = 5;
const RESYNC_INTERVAL_MS = 30_000;

type ClockSample = {
  offset: number;
  rtt: number;
  localTime: number;
};

export class Clock {
  private connection: Connection;
  private _offset = 0;
  private _error = Number.POSITIVE_INFINITY;
  private baseLocalTime: number | null = null;
  private driftRate = 0;
  private resyncTimer: ReturnType<typeof setTimeout> | null = null;
  private resyncPaused = false;
  private syncPromise: Promise<number> | null = null;

  constructor(connection: Connection) {
    this.connection = connection;
  }

  get offset(): number {
    if (this.baseLocalTime === null) return this._offset;
    return this._offset + (Date.now() - this.baseLocalTime) * this.driftRate;
  }

  /** Estimated uncertainty in milliseconds (approximately half the minimum RTT). */
  get error(): number {
    return this._error;
  }

  /** Whether at least one clock-sync round has completed successfully. */
  get synchronized(): boolean {
    return this.baseLocalTime !== null;
  }

  now(): number {
    return Date.now() + this.offset;
  }

  async sync(samples = MIN_SAMPLE_COUNT): Promise<number> {
    if (this.syncPromise) return this.syncPromise;

    this.clearResyncTimer();
    this.syncPromise = this.performSync(Math.max(MIN_SAMPLE_COUNT, Math.floor(samples)));
    try {
      return await this.syncPromise;
    } finally {
      this.syncPromise = null;
      if (this.synchronized) this.scheduleResync();
    }
  }

  /** Pause automatic re-sync while the connection is unavailable. */
  pause(): void {
    this.resyncPaused = true;
    this.clearResyncTimer();
  }

  /** Resume automatic re-sync after reconnecting, if the clock was synced before. */
  resume(): void {
    this.resyncPaused = false;
    if (this.synchronized) this.scheduleResync();
  }

  private async performSync(sampleCount: number): Promise<number> {
    const clockSamples: ClockSample[] = [];

    for (let i = 0; i < sampleCount; i++) {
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
      if (typeof serverTime !== "number") continue;

      const serverRecvTime = response.payload?.serverRecvTime;
      const serverSendTime = response.payload?.serverSendTime;
      const hasFourTimestamps =
        typeof serverRecvTime === "number" && typeof serverSendTime === "number";
      const rtt = hasFourTimestamps ? t4 - t1 - (serverSendTime - serverRecvTime) : t4 - t1;
      const offset = hasFourTimestamps
        ? (serverRecvTime - t1 + (serverSendTime - t4)) / 2
        : serverTime - (t1 + rtt / 2);

      if (Number.isFinite(rtt) && rtt >= 0 && Number.isFinite(offset)) {
        clockSamples.push({ offset, rtt, localTime: (t1 + t4) / 2 });
      }
    }

    if (clockSamples.length === 0) {
      throw new StarfishError(
        "CLOCK_SYNC_FAILED",
        `Clock sync failed: no server time in ${sampleCount} sample(s).`,
      );
    }

    const minRtt = Math.min(...clockSamples.map((sample) => sample.rtt));
    const bestSamples = clockSamples.filter((sample) => sample.rtt === minRtt);
    const nextOffset = average(bestSamples.map((sample) => sample.offset));
    const nextLocalTime = average(bestSamples.map((sample) => sample.localTime));

    if (this.baseLocalTime !== null && nextLocalTime > this.baseLocalTime) {
      this.driftRate = (nextOffset - this._offset) / (nextLocalTime - this.baseLocalTime);
    }
    this._offset = nextOffset;
    this.baseLocalTime = nextLocalTime;
    this._error = minRtt / 2;
    return this.offset;
  }

  /**
   * Schedule `callback` to run at `serverTime` (server clock). The offset is
   * captured at call time — a later `sync()` won't retime an already-scheduled
   * callback. A `serverTime` already in the past fires on the next tick (delay 0).
   * Returns an {@link Unsubscribe} that cancels the pending callback if called
   * before it fires (environment-neutral — no raw timer handle to clear).
   */
  runAt(serverTime: number, callback: () => void): Unsubscribe {
    const clockRate = Math.max(Number.EPSILON, 1 + this.driftRate);
    const delay = Math.max(0, (serverTime - this.now()) / clockRate);
    const timer = setTimeout(callback, delay);
    return () => clearTimeout(timer);
  }

  private scheduleResync(): void {
    if (this.resyncPaused || this.resyncTimer) return;
    this.resyncTimer = setTimeout(() => {
      this.resyncTimer = null;
      void this.sync().catch(() => {});
    }, RESYNC_INTERVAL_MS);
  }

  private clearResyncTimer(): void {
    if (!this.resyncTimer) return;
    clearTimeout(this.resyncTimer);
    this.resyncTimer = null;
  }
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
