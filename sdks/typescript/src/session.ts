import { StarfishError, type StarfishFrame, type JoinOptions, type ClientInfo } from "./types.js";
import type { JoinResult, JoinSnapshot } from "./session-types.js";
import type { Connection } from "./connection.js";
import { nextId } from "./id.js";
import { Observable, EventStream } from "./emitter.js";
import { requireIdentifier } from "./identifiers.js";
import { validateMetaSize } from "./limits.js";

export class Session {
  private connection: Connection;
  private _session: string | null = null;
  private _clients = new Map<string, ClientInfo>();

  readonly clients$ = new Observable<ClientInfo[]>([]);
  readonly peers$ = new Observable<ClientInfo[]>([]);
  // Emits the client list from each join response, once per join. Presence
  // subscribes to seed peer presence sync-on-join (§6.5) without re-applying
  // join-time presence on later roster changes.
  readonly joined$ = new EventStream<ClientInfo[]>();

  constructor(connection: Connection) {
    this.connection = connection;
  }

  get current(): string | null {
    return this._session;
  }

  get clientId(): string | null {
    return this.connection.clientId;
  }

  require(): string {
    if (!this._session) {
      throw new StarfishError("NO_SESSION", "Not in a session. Call join() first.");
    }
    return this._session;
  }

  async join(session: string, options?: JoinOptions): Promise<JoinResult> {
    requireIdentifier(session, "Session name");
    validateMetaSize(options?.meta, "Join meta");

    const payload: Record<string, unknown> = {
      name: options?.name ?? this.connection.clientId ?? "client",
      role: options?.role ?? "default",
      meta: options?.meta ?? {},
    };
    // Send create only when the caller sets it. An omitted create is not-create
    // server-side (§6.2); SDKs MUST NOT default it to true.
    if (options?.create !== undefined) {
      payload.create = options.create;
    }
    // Send instance only when set; the server defaults a missing instance to
    // "default" (§6.1).
    if (options?.instance !== undefined) {
      payload.instance = options.instance;
    }
    // Send snapshot only when the caller opts in; an omitted snapshot means no
    // state snapshot (§6.5, server default "none"). Peer presence comes back on
    // the client list regardless.
    if (options?.snapshot !== undefined) {
      payload.snapshot = { state: options.snapshot.state ?? "none" };
    }

    const frame: StarfishFrame = {
      header: {
        id: nextId("join"),
        resource: "session",
        method: "join",
        kind: "request",
        session,
      },
      payload,
    };

    const response = await this.connection.sendAndWait(frame);
    this._session = session;

    const clients: ClientInfo[] = (response.payload?.clients as ClientInfo[]) ?? [];
    this._clients.clear();
    for (const c of clients) {
      this._clients.set(c.id, c);
    }
    this.updateObservables();
    this.joined$.emit(clients);

    return {
      session,
      clients,
      snapshot: response.payload?.snapshot as JoinSnapshot | undefined,
    };
  }

  // Fire-and-forget: the leave frame is sent without awaiting a server ack (the
  // server needs no round-trip to drop us), so the return type is synchronous
  // `void` rather than an over-promising `Promise<void>` (M8).
  leave(): void {
    if (!this._session) return;

    const frame: StarfishFrame = {
      header: {
        id: nextId("leave"),
        resource: "session",
        method: "leave",
        kind: "request",
        session: this._session,
      },
    };

    this.connection.send(frame);
    this._session = null;
    this._clients.clear();
    this.updateObservables();
  }

  handleFrame(frame: StarfishFrame): void {
    if (!this._session || frame.header.session !== this._session) return;
    if (frame.header.resource !== "session") return;

    switch (frame.header.method) {
      case "connected": {
        const client = frame.payload?.client as ClientInfo | undefined;
        if (client) {
          this._clients.set(client.id, client);
          this.updateObservables();
        }
        break;
      }
      case "disconnected": {
        const clientId = frame.payload?.clientId as string | undefined;
        if (clientId) {
          this._clients.delete(clientId);
          this.updateObservables();
        }
        break;
      }
    }
  }

  private updateObservables(): void {
    const all = Array.from(this._clients.values());
    this.clients$.set(all);
    this.peers$.set(all.filter((c) => c.id !== this.clientId));
  }
}
