/**
 * Session join types (spec §6): the `join` request options — including the
 * opt-in join-time state snapshot (§6.5) — and the peer descriptors returned on
 * the join response's client list.
 */

import type { ClientIdentity } from "./identity-types.js";

export interface JoinOptions extends ClientIdentity {
  /**
   * Create the session if it doesn't exist (§6.2). Omitted by default, which
   * the server treats as `false` (join-only); pass `true` for join-or-create.
   */
  create?: boolean;
  /**
   * Instantiation discriminator for the session name (§6.1). Lets a stable
   * session name be reused for distinct rooms over time. Omit for the
   * `"default"` instance.
   */
  instance?: string;
  /**
   * Opt-in join-time state snapshot (§6.5). `state` selects the shared-state
   * snapshot mode; peer presence is always returned on the client list
   * regardless. Omit for no state snapshot (the server default, `"none"`).
   */
  snapshot?: { state?: SnapshotStateMode };
}

/**
 * Shared-state snapshot mode requested on join (§6.5). `"none"` (default) omits
 * the state snapshot; `"manifest"` returns `{ key, version }` per session-scoped
 * key; `"values"` returns the full current state inline (`{ key, version, value }`).
 */
export type SnapshotStateMode = "none" | "manifest" | "values";

export interface JoinSnapshotEntry {
  key: string;
  version: number;
  /**
   * The current value. Present only for a `"values"` snapshot. Absent for a
   * `"manifest"` entry — and for a `"values"` entry the server capped down to a
   * manifest entry (§6.5), which the client must fetch explicitly via `get`.
   */
  value?: unknown;
}

/** The join response's shared-state snapshot, present only when requested (§6.5). */
export interface JoinSnapshot {
  state?: JoinSnapshotEntry[];
}

/**
 * The result of joining a session (§6): the session name landed in, the current
 * client roster (including self), and the opt-in state snapshot when one was
 * requested. The raw protocol frame is reachable via `on`/`events$`.
 */
export interface JoinResult {
  session: string;
  clients: ClientInfo[];
  snapshot?: JoinSnapshot;
}

export interface ClientInfo extends ClientIdentity {
  id: string;
  /**
   * The peer's current presence (§11), when it has set any. Populated from the
   * join response for presence sync-on-join (§6.5) and kept current thereafter.
   * Absent for a peer that has not set presence.
   */
  presence?: unknown;
}
