/**
 * Leading + trailing edge throttle for presence updates.
 *
 * The first call in a window is sent immediately; the last call made within the
 * window is flushed when the window elapses. Without the trailing flush, the
 * final position a peer settles on almost always lands inside a window and is
 * never transmitted, leaving remote cursors stopped a few pixels short of the
 * real position (adapter review C2).
 */
export class PresenceThrottle {
  private lastSentTime = 0;
  private pending: Record<string, unknown> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly throttleMs: number,
    private readonly send: (data: Record<string, unknown>) => void,
  ) {}

  set(data: Record<string, unknown>): void {
    const now = Date.now();
    const elapsed = now - this.lastSentTime;
    if (elapsed >= this.throttleMs) {
      // Leading edge: send immediately and open a new throttle window.
      this.lastSentTime = now;
      this.pending = null;
      this.send(data);
      return;
    }
    // Inside the window: remember the latest value and flush it when the
    // window elapses so peers settle on the sender's real position.
    this.pending = data;
    if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), this.throttleMs - elapsed);
    }
  }

  /** Cancel any pending trailing flush. */
  stop(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = null;
  }

  private flush(): void {
    this.timer = null;
    if (this.pending === null) return;
    const data = this.pending;
    this.pending = null;
    this.lastSentTime = Date.now();
    this.send(data);
  }
}
