/**
 * Shared-data plane types (spec §12). `SaveOptions` describes a write; the
 * `changed` event and `save`/`get` responses are surfaced as a `DataResult`.
 */

export type DataOp =
  | "replace"
  | "merge"
  | "set.add"
  | "set.remove"
  | "list.add"
  | "list.remove"
  | "counter.add"
  | "delete";

export interface SaveOptions {
  key: string;
  scope: "self" | "session";
  op: DataOp;
  data?: unknown;
  expectedVersion?: number;
}

/**
 * Selects the keys and/or prefixes for a per-key data subscription (§12.4). At
 * least one key or prefix must be present when passed to {@link Data.subscribe};
 * {@link Data.unsubscribe} with neither clears all subscriptions.
 */
export interface DataSubscribeOptions {
  keys?: string[];
  prefixes?: string[];
}

export interface DataResult {
  key: string;
  scope: "self" | "session";
  data: unknown;
  version: number;
  /** The operation that produced this change. Only set on data-change events. */
  op?: DataOp;
  /** The client that applied this change. Only set on data-change events. */
  updatedBy?: string;
}
