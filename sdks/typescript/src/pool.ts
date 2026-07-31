import type { StarfishFrame } from "./types.js";
import type {
  PoolEnterOptions,
  PoolPolicyEnterOptions,
  PoolMatchedEvent,
  PoolMember,
} from "./pool-types.js";
import type { Connection } from "./connection.js";
import { nextId } from "./id.js";
import { EventStream, type ReadonlyObservable } from "./emitter.js";
import { PoolRoster } from "./pool-roster.js";
import { requireIdentifier, requireGroups } from "./identifiers.js";
import { buildAdHocEnter, buildPolicyEnter } from "./pool-enter.js";

export class Pool {
  private connection: Connection;
  private currentPool: string | null = null;
  private roster = new PoolRoster();

  readonly matched$ = new EventStream<PoolMatchedEvent>();
  readonly proposal$ = new EventStream<{
    pool: string;
    from: string;
    attributes?: Record<string, unknown>;
  }>();
  readonly claimRejected$ = new EventStream<{ pool: string; target: string }>();

  constructor(connection: Connection) {
    this.connection = connection;
  }

  /** Read-only view of the current pool's members. */
  get members$(): ReadonlyObservable<PoolMember[]> {
    return this.roster.members$;
  }

  /**
   * Enter a pool to be matched into a session (§7.3). Two forms: **ad-hoc**
   * `enter(poolName, { groupSize, … })` (client-named pool + config; implicit /
   * non-lockdown Projects) and **policy-based** `enter({ policy, attributes })`
   * (references a declared policy, or the Project default; the policy owns
   * `mode`/`groupSize`/`filter`, §26.4). Matchmaking precedes session membership
   * — on `matched` the client joins the server-minted session (§7.9).
   */
  async enter(poolName: string, options: PoolEnterOptions): Promise<StarfishFrame>;
  async enter(options: PoolPolicyEnterOptions): Promise<StarfishFrame>;
  async enter(
    poolOrOptions: string | PoolPolicyEnterOptions,
    options?: PoolEnterOptions,
  ): Promise<StarfishFrame> {
    const { payload, optimisticPool } =
      typeof poolOrOptions === "string"
        ? buildAdHocEnter(poolOrOptions, options as PoolEnterOptions)
        : buildPolicyEnter(poolOrOptions);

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
    this.currentPool = optimisticPool;
    try {
      const response = await this.connection.sendAndWait(frame);
      // For a default-policy entry the pool name is unknown until the response;
      // reconcile currentPool with the server-reported pool so events route.
      const resolvedPool = response.payload?.pool;
      if (typeof resolvedPool === "string") this.currentPool = resolvedPool;
      if (response.payload?.members) {
        this.roster.addAll(response.payload.members as PoolMember[]);
      }
      return response;
    } catch (err) {
      // Undo the optimistic currentPool (unless a concurrent enter already moved
      // it on) so handleFrame stops accepting events for a pool never entered.
      if (this.currentPool === optimisticPool) {
        this.currentPool = previousPool;
        if (previousPool === null) this.roster.clear();
      }
      throw err;
    }
  }

  leave(poolName: string): void {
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
    this.connection.send({
      header: { id: nextId("pool"), resource: "pool", method, kind: "request" },
      payload,
    });
  }

  private clearState(): void {
    this.currentPool = null;
    this.roster.clear();
  }
}
