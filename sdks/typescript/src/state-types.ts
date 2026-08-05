/**
 * Shared-state types (spec §12). `SetOptions` describes a write; the `changed`
 * event and `set`/`get` responses are surfaced as a `StateResult`.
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

export interface SetOptions {
  key: string;
  scope: "self" | "session";
  op: StateOp;
  value?: unknown;
  expectedVersion?: number;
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

export interface StateResult {
  key: string;
  scope: "self" | "session";
  value: unknown;
  version: number;
  /** The operation that produced this change. Only set on state-change events. */
  op?: StateOp;
  /** The client that applied this change. Only set on state-change events. */
  updatedBy?: string;
}
