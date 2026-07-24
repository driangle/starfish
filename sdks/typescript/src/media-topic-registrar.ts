import type { StarfishFrame } from "./types.js";
import type { Connection } from "./connection.js";
import type { Session } from "./session.js";
import { nextId } from "./id.js";

/**
 * Tracks publisher interest for media topics (spec §17.2). Registers sender
 * intent on the first publication for a topic and withdraws it when the last one
 * stops, so the server delivers the `topic/peers` map to a publisher without it
 * subscribing to — and thereby receiving — its own topic.
 */
export class TopicRegistrar {
  /** Active publications per topic; a topic is registered while this is > 0. */
  private counts = new Map<string, number>();

  constructor(
    private session: Session,
    private connection: Connection,
  ) {}

  /** Note a new publication on `topic`, registering interest on the first. */
  add(topic: string): void {
    const count = this.counts.get(topic) ?? 0;
    this.counts.set(topic, count + 1);
    if (count === 0) this.send("register", topic);
  }

  /**
   * Note a publication on `topic` stopping. Returns `true` when the last one is
   * gone (interest withdrawn), so the caller can drop any cached state.
   */
  remove(topic: string): boolean {
    const count = this.counts.get(topic) ?? 0;
    if (count > 1) {
      this.counts.set(topic, count - 1);
      return false;
    }
    this.counts.delete(topic);
    if (count === 1) {
      this.send("unregister", topic);
      return true;
    }
    return false;
  }

  private send(method: "register" | "unregister", topic: string): void {
    const sessionName = this.session.current;
    if (!sessionName) return;

    const frame: StarfishFrame = {
      header: {
        id: nextId("reg"),
        resource: "topic",
        method,
        kind: "request",
        session: sessionName,
        topic,
      },
    };
    this.connection.send(frame);
  }
}
