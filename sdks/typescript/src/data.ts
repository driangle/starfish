import { StarfishError, type StarfishFrame } from "./types.js";
import type { SaveOptions, DataResult, DataOp, DataSubscribeOptions } from "./data-types.js";
import type { Connection } from "./connection.js";
import type { Session } from "./session.js";
import { nextId } from "./id.js";
import { EventStream } from "./emitter.js";
import { MAX_DATA_VALUE_SIZE, validatePayloadSize } from "./limits.js";
import { validateSerializable } from "./validate.js";
import { requireIdentifier } from "./identifiers.js";
import { requirePayload, requireString, requireNumber } from "./parse.js";
import { DataSubscriptions, subscriptionFrame } from "./data-subscriptions.js";

export class Data {
  private connection: Connection;
  private session: Session;
  private dataStreams = new Map<string, EventStream<DataResult>>();
  private subs = new DataSubscriptions();

  readonly changed$ = new EventStream<DataResult>();

  constructor(connection: Connection, session: Session) {
    this.connection = connection;
    this.session = session;
    // Data subscriptions are per-connection and dropped even across a resume
    // (§12.4); replay them when the welcome reports a successful resume.
    connection.welcome$.subscribe((w) => {
      if (w.payload?.resumed === true) this.resubscribe();
    });
  }

  handleFrame(frame: StarfishFrame): void {
    if (frame.header.resource === "data" && frame.header.method === "changed" && frame.payload) {
      const key = frame.payload.key as string;
      const scope = frame.payload.scope as "self" | "session";

      // Apply the per-key subscription filter (§12.4) before fanning out.
      if (!this.subs.delivers(key, scope)) return;

      const result: DataResult = {
        key,
        scope,
        data: frame.payload.data,
        version: frame.payload.version as number,
        op: frame.payload.op as DataOp | undefined,
        updatedBy: frame.payload.updatedBy as string | undefined,
      };
      this.changed$.emit(result);

      const stream = this.dataStreams.get(result.key);
      if (stream) {
        stream.emit(result);
      }
    }
  }

  key$(key: string): EventStream<DataResult> {
    let stream = this.dataStreams.get(key);
    if (!stream) {
      stream = new EventStream<DataResult>();
      this.dataStreams.set(key, stream);
    }
    return stream;
  }

  async save(options: SaveOptions): Promise<DataResult> {
    const sessionName = this.requireSession();
    requireIdentifier(options.key, "Data key");

    if (options.data !== undefined) {
      validateSerializable(options.data, "Data value");
      const json = JSON.stringify(options.data);
      validatePayloadSize(json, MAX_DATA_VALUE_SIZE, "Data value");
    }

    const payload: any = {
      key: options.key,
      scope: options.scope,
      op: options.op,
    };
    if (options.data !== undefined) payload.data = options.data;
    if (options.expectedVersion !== undefined) payload.expectedVersion = options.expectedVersion;

    const frame: StarfishFrame = {
      header: {
        id: nextId("dsave"),
        resource: "data",
        method: "save",
        kind: "request",
        session: sessionName,
      },
      payload,
    };

    const response = await this.connection.sendAndWait(frame);
    return this.toDataResult(response, "Data save");
  }

  async get(options: { key: string; scope: "self" | "session" }): Promise<DataResult> {
    const sessionName = this.requireSession();
    requireIdentifier(options.key, "Data key");
    const frame: StarfishFrame = {
      header: {
        id: nextId("dget"),
        resource: "data",
        method: "get",
        kind: "request",
        session: sessionName,
      },
      payload: { key: options.key, scope: options.scope },
    };

    const response = await this.connection.sendAndWait(frame);
    return this.toDataResult(response, "Data get");
  }

  /**
   * Registers a per-key/prefix subscription for `session`-scoped data (§12.4).
   * At least one key or prefix is required. Repeated calls are additive: the
   * connection's subscription set becomes the union of everything registered.
   * Once any subscription is active, `data/changed` events (and both `changed$`
   * and `key$` streams) fire only for keys that exactly match a subscribed key
   * or start with a subscribed prefix.
   */
  async subscribe(options: DataSubscribeOptions): Promise<void> {
    const keys = options.keys ?? [];
    const prefixes = options.prefixes ?? [];
    if (keys.length === 0 && prefixes.length === 0) {
      throw new StarfishError(
        "VALIDATION_ERROR",
        "Data subscribe requires at least one key or prefix",
      );
    }
    const sessionName = this.requireSession();
    await this.connection.sendAndWait(subscriptionFrame("subscribe", sessionName, keys, prefixes));
    this.subs.add(keys, prefixes);
  }

  /**
   * Removes specific keys and/or prefixes from the subscription set. Omitting
   * both clears **all** data subscriptions for the connection, restoring the
   * firehose. Idempotent (§12.4): removing something never subscribed is a
   * no-op. Delivery is fire-and-forget (mirroring topic unsubscribe); the local
   * set is updated regardless.
   */
  unsubscribe(options: DataSubscribeOptions = {}): void {
    const keys = options.keys ?? [];
    const prefixes = options.prefixes ?? [];
    const sessionName = this.requireSession();
    this.connection.send(subscriptionFrame("unsubscribe", sessionName, keys, prefixes));

    if (keys.length === 0 && prefixes.length === 0) this.subs.clear();
    else this.subs.remove(keys, prefixes);
  }

  /**
   * Re-establishes the current subscription set on a new connection.
   * Subscriptions are per-connection (§12.4), so this runs after a successful
   * resume. It sends a single additive `data/subscribe` carrying the full set
   * and is best-effort: an empty set is a no-op.
   */
  resubscribe(): void {
    if (this.subs.isEmpty()) return;
    const session = this.session.current;
    if (!session) return;
    const { keys, prefixes } = this.subs.snapshot();
    this.connection.send(subscriptionFrame("subscribe", session, keys, prefixes));
  }

  /** Validates an untrusted data response into a typed {@link DataResult}. */
  private toDataResult(response: StarfishFrame, context: string): DataResult {
    const payload = requirePayload(response, context);
    const scope = requireString(payload, "scope", context);
    if (scope !== "self" && scope !== "session") {
      throw new StarfishError("MALFORMED_RESPONSE", `${context}: unexpected scope "${scope}"`);
    }
    return {
      key: requireString(payload, "key", context),
      scope,
      data: payload.data,
      version: requireNumber(payload, "version", context),
    };
  }

  private requireSession(): string {
    const session = this.session.current;
    if (!session) {
      throw new StarfishError("NO_SESSION", "Not in a session. Call join() first.");
    }
    return session;
  }
}
