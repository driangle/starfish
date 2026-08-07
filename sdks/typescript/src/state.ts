import { StarfishError, type StarfishFrame } from "./types.js";
import type {
  SetOptions,
  GetOptions,
  StateResult,
  StateOp,
  StateScope,
  StateSubscribeOptions,
} from "./state-types.js";
import type { Connection } from "./connection.js";
import type { Session } from "./session.js";
import { nextId } from "./id.js";
import { EventStream } from "./emitter.js";
import { MAX_STATE_VALUE_SIZE, validatePayloadSize } from "./limits.js";
import { validateSerializable } from "./validate.js";
import { requireIdentifier } from "./identifiers.js";
import { requirePayload, requireString, requireNumber } from "./parse.js";
import { StateSubscriptions, subscriptionFrame } from "./state-subscriptions.js";

export class State {
  private connection: Connection;
  private session: Session;
  private keyStreams = new Map<string, EventStream<StateResult>>();
  private subs = new StateSubscriptions();

  /** Every state change for keys this connection is subscribed to (the firehose). */
  readonly changes$ = new EventStream<StateResult>();

  constructor(connection: Connection, session: Session) {
    this.connection = connection;
    this.session = session;
    // State subscriptions are per-connection and dropped even across a resume
    // (§12.4); replay them when the welcome reports a successful resume.
    connection.welcome$.subscribe((w) => {
      if (w.payload?.resumed === true) this.resubscribe();
    });
  }

  handleFrame(frame: StarfishFrame): void {
    if (frame.header.resource === "state" && frame.header.method === "changed" && frame.payload) {
      const key = frame.payload.key as string;
      const scope = frame.payload.scope as StateScope;

      // Apply the per-key subscription filter (§12.4) before fanning out.
      if (!this.subs.delivers(key, scope)) return;

      const result: StateResult = {
        key,
        scope,
        value: frame.payload.value,
        version: frame.payload.version as number,
        op: frame.payload.op as StateOp | undefined,
        updatedBy: frame.payload.updatedBy as string | undefined,
      };
      this.changes$.emit(result);

      const stream = this.keyStreams.get(result.key);
      if (stream) {
        stream.emit(result);
      }
    }
  }

  /** Changes for a single `key` (memoized: repeated calls return the same stream). */
  keyChanges$<T = unknown>(key: string): EventStream<StateResult<T>> {
    let stream = this.keyStreams.get(key);
    if (!stream) {
      stream = new EventStream<StateResult>();
      this.keyStreams.set(key, stream);
    }
    // Callers opt into the value type per call; the memoized stream is untyped
    // internally (a single stream serves every T requested for this key).
    return stream as unknown as EventStream<StateResult<T>>;
  }

  async set(options: SetOptions): Promise<StateResult> {
    const sessionName = this.requireSession();
    requireIdentifier(options.key, "State key");

    if (options.value !== undefined) {
      validateSerializable(options.value, "State value");
      const json = JSON.stringify(options.value);
      validatePayloadSize(json, MAX_STATE_VALUE_SIZE, "State value");
    }

    const payload: any = {
      key: options.key,
      scope: options.scope,
      op: options.op,
    };
    if (options.value !== undefined) payload.value = options.value;
    if (options.expectedVersion !== undefined) payload.expectedVersion = options.expectedVersion;

    const frame: StarfishFrame = {
      header: {
        id: nextId("sset"),
        resource: "state",
        method: "set",
        kind: "request",
        session: sessionName,
      },
      payload,
    };

    const response = await this.connection.sendAndWait(frame);
    return this.toStateResult(response, "State set");
  }

  async get<T = unknown>(options: GetOptions): Promise<StateResult<T>> {
    const sessionName = this.requireSession();
    requireIdentifier(options.key, "State key");
    const frame: StarfishFrame = {
      header: {
        id: nextId("sget"),
        resource: "state",
        method: "get",
        kind: "request",
        session: sessionName,
      },
      payload: { key: options.key, scope: options.scope },
    };

    const response = await this.connection.sendAndWait(frame);
    return this.toStateResult(response, "State get") as StateResult<T>;
  }

  /**
   * Registers a per-key/prefix subscription for `session`-scoped state (§12.4).
   * At least one key or prefix is required. Repeated calls are additive: the
   * connection's subscription set becomes the union of everything registered.
   * Once any subscription is active, `state/changed` events (and both `changes$`
   * and `keyChanges$`) fire only for keys that exactly match a subscribed key or
   * start with a subscribed prefix.
   */
  async subscribe(options: StateSubscribeOptions): Promise<void> {
    const keys = options.keys ?? [];
    const prefixes = options.prefixes ?? [];
    if (keys.length === 0 && prefixes.length === 0) {
      throw new StarfishError(
        "VALIDATION_ERROR",
        "State subscribe requires at least one key or prefix",
      );
    }
    const sessionName = this.requireSession();
    await this.connection.sendAndWait(subscriptionFrame("subscribe", sessionName, keys, prefixes));
    this.subs.add(keys, prefixes);
  }

  /**
   * Removes specific keys/prefixes from the subscription set; omitting both
   * clears **all** subscriptions (restoring the firehose). Idempotent (§12.4)
   * and fire-and-forget: the local set is updated regardless.
   */
  unsubscribe(options: StateSubscribeOptions = {}): void {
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
   * resume. It sends a single additive `state/subscribe` carrying the full set
   * and is best-effort: an empty set is a no-op.
   */
  resubscribe(): void {
    if (this.subs.isEmpty()) return;
    const session = this.session.current;
    if (!session) return;
    const { keys, prefixes } = this.subs.snapshot();
    this.connection.send(subscriptionFrame("subscribe", session, keys, prefixes));
  }

  /** Validates an untrusted state response into a typed {@link StateResult}. */
  private toStateResult(response: StarfishFrame, context: string): StateResult {
    const payload = requirePayload(response, context);
    const scope = requireString(payload, "scope", context);
    if (scope !== "self" && scope !== "session") {
      throw new StarfishError("MALFORMED_RESPONSE", `${context}: unexpected scope "${scope}"`);
    }
    return {
      key: requireString(payload, "key", context),
      scope,
      value: payload.value,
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
