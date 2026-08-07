/**
 * Shared-state types (spec §12). `SetOptions` describes a write; the `changed`
 * event and `set`/`get` responses are surfaced as a `StateResult`.
 */

/**
 * A state mutation (§12). Whole-value ops are bare verbs (`replace`, `merge`,
 * `delete`); ops that act on a container use the deliberate `type.action`
 * grammar (`set.add`, `list.remove`, `counter.add`) so the target data structure
 * is explicit at the call site. The two forms are intentional, not an oversight.
 */
export type StateOp =
  | "replace"
  | "merge"
  | "set.add"
  | "set.remove"
  | "list.add"
  | "list.remove"
  | "counter.add"
  | "delete";

/** Which state store a key lives in: the caller's own or the shared session. */
export type StateScope = "self" | "session";

export interface SetOptions {
  key: string;
  scope: StateScope;
  op: StateOp;
  value?: unknown;
  expectedVersion?: number;
}

/** Selects a single key to read from the state store (§12). */
export interface GetOptions {
  key: string;
  scope: StateScope;
}

/**
 * Selects the keys and/or prefixes for a per-key state subscription (§12.4). At
 * least one key or prefix must be present when passed to {@link State.subscribe};
 * {@link State.unsubscribe} with neither clears all subscriptions.
 */
export interface StateSubscribeOptions {
  keys?: string[];
  prefixes?: string[];
}

export interface StateResult<T = unknown> {
  key: string;
  scope: StateScope;
  value: T;
  version: number;
  /** The operation that produced this change. Only set on state-change events. */
  op?: StateOp;
  /** The client that applied this change. Only set on state-change events. */
  updatedBy?: string;
}
