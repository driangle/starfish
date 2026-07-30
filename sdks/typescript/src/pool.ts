import { StarfishError, type StarfishFrame } from "./types.js";
import type { PoolEnterOptions, PoolMatchedEvent, PoolMember } from "./pool-types.js";
import type { Connection } from "./connection.js";
import type { Session } from "./session.js";
import { nextId } from "./id.js";
import { EventStream, type ReadonlyObservable } from "./emitter.js";
import { PoolRoster } from "./pool-roster.js";
import { requireIdentifier, requireGroupSize, requireGroups } from "./identifiers.js";

export class Pool {
  private connection: Connection;
  private session: Session;
  private currentPool: string | null = null;
  private roster = new PoolRoster();

  readonly matched$ = new EventStream<PoolMatchedEvent>();
  readonly proposal$ = new EventStream<{
    pool: string;
    from: string;
    attributes?: Record<string, unknown>;
  }>();
  readonly claimRejected$ = new EventStream<{ pool: string; target: string }>();

  constructor(connection: Connection, session: Session) {
    this.connection = connection;
    this.session = session;
  }

  /** Read-only view of the current pool's members. */
  get members$(): ReadonlyObservable<PoolMember[]> {
    return this.roster.members$;
  }

  async enter(poolName: string, options: PoolEnterOptions): Promise<StarfishFrame> {
    this.requireSession();
    requireIdentifier(poolName, "Pool name");
    requireGroupSize(options.groupSize, "groupSize");

    // Only include optional fields when defined — the frame serializer rejects
    // explicit `undefined` values.
    const payload: Record<string, unknown> = {
      pool: poolName,
      groupSize: options.groupSize,
    };
    if (options.mode !== undefined) payload.mode = options.mode;
    if (options.role !== undefined) payload.role = options.role;
    if (options.attributes !== undefined) payload.attributes = options.attributes;
    if (options.filter !== undefined) payload.filter = options.filter;
    if (options.create !== undefined) payload.create = options.create;

    const frame: StarfishFrame = {
      header: {
        id: nextId("pool"),
        resource: "pool",
        method: "enter",
        kind: "request",
      },
      payload,
    };

    // Set currentPool before awaiting so an immediate "matched" event (dropped by
    // handleFrame unless it matches currentPool) isn't lost. Catch rolls back (M7).
    const previousPool = this.currentPool;
    this.currentPool = poolName;
    try {
      const response = await this.connection.sendAndWait(frame);
      if (response.payload?.members) {
        this.roster.addAll(response.payload.members as PoolMember[]);
      }
      return response;
    } catch (err) {
      // Undo the optimistic currentPool (unless a concurrent enter already moved
      // it on) so handleFrame stops accepting events for a pool never entered.
      if (this.currentPool === poolName) {
        this.currentPool = previousPool;
        if (previousPool === null) this.roster.clear();
      }
      throw err;
    }
  }

  leave(poolName: string): void {
    this.requireSession();
    requireIdentifier(poolName, "Pool name");

    const frame: StarfishFrame = {
      header: {
        id: nextId("pool"),
        resource: "pool",
        method: "leave",
        kind: "request",
      },
      payload: { pool: poolName },
    };

    this.connection.send(frame);

    if (this.currentPool === poolName) {
      this.clearState();
    }
  }

  claim(poolName: string, targetId: string): void {
    requireIdentifier(poolName, "Pool name");
    requireIdentifier(targetId, "Target id");
    this.sendPoolRequest("claim", { pool: poolName, target: targetId });
  }

  accept(poolName: string, fromId: string): void {
    requireIdentifier(poolName, "Pool name");
    requireIdentifier(fromId, "From id");
    this.sendPoolRequest("accept", { pool: poolName, from: fromId });
  }

  reject(poolName: string, fromId: string): void {
    requireIdentifier(poolName, "Pool name");
    requireIdentifier(fromId, "From id");
    this.sendPoolRequest("reject", { pool: poolName, from: fromId });
  }

  async assign(poolName: string, groups: string[][]): Promise<StarfishFrame> {
    this.requireSession();
    requireIdentifier(poolName, "Pool name");
    requireGroups(groups, "groups");

    const frame: StarfishFrame = {
      header: {
        id: nextId("pool"),
        resource: "pool",
        method: "assign",
        kind: "request",
      },
      payload: { pool: poolName, groups },
    };

    return this.connection.sendAndWait(frame);
  }

  handleFrame(frame: StarfishFrame): void {
    if (frame.header.resource !== "pool") return;

    const pool = frame.payload?.pool as string | undefined;
    if (!pool || pool !== this.currentPool) return;

    switch (frame.header.method) {
      case "member-joined":
        this.roster.add(frame.payload!.member as PoolMember);
        break;
      case "member-left":
        this.roster.remove(frame.payload!.memberId as string);
        break;
      case "matched":
        this.matched$.emit({
          pool,
          session: frame.payload!.session as string,
          peers: frame.payload!.peers as PoolMember[],
        });
        this.clearState();
        break;
      case "proposal":
        this.proposal$.emit({
          pool,
          from: frame.payload!.from as string,
          attributes: frame.payload!.attributes as Record<string, unknown> | undefined,
        });
        break;
      case "claim-rejected":
        this.claimRejected$.emit({
          pool,
          target: frame.payload!.target as string,
        });
        break;
    }
  }

  clear(): void {
    this.clearState();
  }

  private sendPoolRequest(method: string, payload: Record<string, unknown>): void {
    this.requireSession();
    this.connection.send({
      header: { id: nextId("pool"), resource: "pool", method, kind: "request" },
      payload,
    });
  }

  private clearState(): void {
    this.currentPool = null;
    this.roster.clear();
  }

  private requireSession(): string {
    const session = this.session.current;
    if (!session) {
      throw new StarfishError("NO_SESSION", "Not in a session. Call join() first.");
    }
    return session;
  }
}
