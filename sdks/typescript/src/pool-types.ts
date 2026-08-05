import type { ClientIdentity } from "./identity-types.js";

export type PoolMode = "auto" | "claim" | "mutual" | "propose" | "delegated";

export type PoolRole = "member" | "matchmaker";

/**
 * A participant in a pool. Part of the shared identity model: it extends
 * {@link ClientIdentity}, so a matched peer is structurally a {@link ClientInfo}
 * (`presence` is the only session-only field, and it is optional) and can be
 * used directly against `peers$`/`ClientInfo` with no field reconciliation.
 * On the wire the pool plane names the metadata bag `attributes`; the SDK
 * exposes it as the unified `meta` (see the pool (de)serialization).
 */
export interface PoolMember extends ClientIdentity {
  id: string;
}

/**
 * Options for the ad-hoc (legacy) `pool/enter` form: the client names the pool
 * and supplies its config. Works in implicit and non-lockdown declared Projects
 * (§7.3); rejected with `project.lockdown` in a locked-down Project.
 */
export interface PoolEnterOptions {
  groupSize: number;
  mode?: PoolMode;
  role?: PoolRole;
  meta?: Record<string, unknown>;
  filter?: Record<string, string>;
  create?: boolean;
}

/**
 * Options for the policy-based `pool/enter` form: the client references a
 * declared matchmaking policy by name (or omits it to use the Project's default
 * policy). The policy owns `mode`/`groupSize`/`filter`, so the client cannot set
 * them (§7.3, §26.4).
 */
export interface PoolPolicyEnterOptions {
  /** Declared policy name. Omit to use the Project's `default` policy. */
  policy?: string;
  role?: PoolRole;
  meta?: Record<string, unknown>;
}

export interface PoolMatchedEvent {
  pool: string;
  session: string;
  peers: PoolMember[];
}

/**
 * A match proposal received from a peer in `propose`/`mutual` modes (§7.6): the
 * peer identified by `from` proposes matching within `pool`. `meta` carries the
 * proposer's opaque attributes when present.
 */
export interface PoolProposalEvent {
  pool: string;
  from: string;
  meta?: Record<string, unknown>;
}

/** Notification that a `claim` on `target` in `pool` was rejected (§7.6). */
export interface PoolClaimRejectedEvent {
  pool: string;
  target: string;
}

/** The result of entering a pool (§7.3): the resolved pool name and its current roster. */
export interface PoolEnterResult {
  pool: string;
  members: PoolMember[];
}

/** One group produced by a matchmaker `assign` (§7.8): the member ids and the session they were placed in. */
export interface PoolAssignment {
  group: string[];
  session: string;
}

/** The result of a matchmaker `assign` (§7.8): the pool and the groups it minted. */
export interface PoolAssignResult {
  pool: string;
  matched: PoolAssignment[];
}
