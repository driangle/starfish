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
