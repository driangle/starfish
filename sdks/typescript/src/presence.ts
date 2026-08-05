import { StarfishError, type StarfishFrame, type ClientInfo } from "./types.js";
import type { Connection } from "./connection.js";
import type { Session } from "./session.js";
import { nextId } from "./id.js";
import { Observable, type ReadonlyObservable } from "./emitter.js";
import { MAX_PRESENCE_SIZE, validatePayloadSize } from "./limits.js";
import { validateSerializable } from "./validate.js";

/**
 * Peer-presence controller (§11). The optional type parameter `T` lets callers
 * type the presence payloads flowing through `presence$` and `set`; it defaults
 * to `unknown`, keeping presence values opaque unless the app narrows them.
 */
export class Presence<T = unknown> {
  private connection: Connection;
  private session: Session;
  private presenceMap = new Map<string, T>();

  private readonly _presence$ = new Observable<Map<string, T>>(new Map());

  /** Read-only view of peer presence, keyed by peer id. */
  get presence$(): ReadonlyObservable<Map<string, T>> {
    return this._presence$;
  }

  constructor(connection: Connection, session: Session) {
    this.connection = connection;
    this.session = session;
    // Presence sync-on-join (§6.5): seed peer presence from each join response.
    session.joined$.subscribe((clients) => this.seed(clients));
  }

  set(payload: T): void {
    const sessionName = this.requireSession();
    validateSerializable(payload, "Presence payload");
    const json = JSON.stringify(payload);
    validatePayloadSize(json, MAX_PRESENCE_SIZE, "Presence payload");

    const frame: StarfishFrame = {
      header: {
        id: nextId("pres"),
        resource: "presence",
        method: "set",
        kind: "request",
        session: sessionName,
      },
      // The transport treats presence payloads opaquely; narrow the public `T`
      // input to the frame's payload shape here.
      payload: payload as Record<string, unknown>,
    };

    this.connection.send(frame);
  }

  /**
   * Seed peer presence from a join response's client list (§6.5). Each peer
   * entry that carries presence is recorded so presence$ reflects sync-on-join
   * without waiting for the next presence/updated event. The local client's own
   * entry is skipped — presence$ tracks peers.
   */
  seed(clients: ClientInfo[]): void {
    const selfId = this.connection.clientId;
    let changed = false;
    for (const client of clients) {
      if (client.id === selfId || client.presence === undefined) continue;
      this.presenceMap.set(client.id, client.presence as T);
      changed = true;
    }
    if (changed) {
      this._presence$.set(new Map(this.presenceMap));
    }
  }

  handleFrame(frame: StarfishFrame): void {
    if (
      frame.header.resource === "presence" &&
      frame.header.method === "updated" &&
      frame.header.from
    ) {
      this.presenceMap.set(frame.header.from, frame.payload as T);
      this._presence$.set(new Map(this.presenceMap));
    }
  }

  clear(): void {
    this.presenceMap.clear();
    this._presence$.set(new Map());
  }

  private requireSession(): string {
    const session = this.session.current;
    if (!session) {
      throw new StarfishError("NO_SESSION", "Not in a session. Call join() first.");
    }
    return session;
  }
}
