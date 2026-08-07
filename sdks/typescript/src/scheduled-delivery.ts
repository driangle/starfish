import type { Clock } from "./clock.js";
import type { Connection } from "./connection.js";
import type { RTC } from "./rtc.js";
import type { StarfishFrame } from "./types.js";
import type { Unsubscribe } from "./emitter.js";

const MAX_SCHEDULE_HORIZON_MS = 5 * 60_000;

/** Holds synchronized cue events until their server-clock surface time (§22.3). */
export class ScheduledDelivery {
  private cancels = new Set<Unsubscribe>();

  constructor(
    private clock: Clock,
    private dispatch: (frame: StarfishFrame) => void,
  ) {}

  bind(connection: Connection, rtc: RTC | null): void {
    connection.frames$.subscribe((frame) =>
      frame.header.resource === "rtc" && rtc ? rtc.handleFrame(frame) : this.handle(frame),
    );
    rtc?.frames$.subscribe((frame) => this.handle(frame));
  }

  handle(frame: StarfishFrame): void {
    const { execAt, resource, method } = frame.header;
    const schedulable =
      (resource === "topic" && method === "message") ||
      (resource === "message" && method === "message") ||
      (resource === "session" && method === "broadcast");

    if (
      !schedulable ||
      typeof execAt !== "number" ||
      !this.clock.synchronized ||
      execAt <= this.clock.now()
    ) {
      this.dispatch(frame);
      return;
    }

    // Clamp far-future cues to a bounded local hold so an untrusted sender
    // cannot retain payloads and timers indefinitely (§22.3).
    const targetTime = Math.min(execAt, this.clock.now() + MAX_SCHEDULE_HORIZON_MS);
    const cancel = this.clock.runAt(targetTime, () => {
      this.cancels.delete(cancel);
      this.dispatch(frame);
    });
    this.cancels.add(cancel);
  }

  clear(): void {
    for (const cancel of this.cancels) cancel();
    this.cancels.clear();
  }
}
