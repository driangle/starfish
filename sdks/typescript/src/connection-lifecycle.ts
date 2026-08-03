import type { Clock } from "./clock.js";
import type { Connection } from "./connection.js";
import type { Heartbeat } from "./heartbeat.js";

/** Keep periodic connection services aligned with socket availability. */
export function bindConnectionLifecycle(
  connection: Connection,
  heartbeat: Heartbeat,
  clock: Clock,
): void {
  connection.state$.subscribe((state) => {
    if (state === "connected") {
      heartbeat.start();
      clock.resume();
    } else {
      heartbeat.stop();
      clock.pause();
    }
  });
}
