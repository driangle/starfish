import type {
  PoolMember,
  PoolMatchedEvent,
  PoolProposalEvent,
  PoolClaimRejectedEvent,
  PoolAssignResult,
  PoolAssignment,
} from "./pool-types.js";

/**
 * Decode a pool member from its wire form. The pool plane carries a member's
 * metadata bag under `attributes` on the wire (spec §7), while the SDK exposes
 * it as the unified identity field `meta` (shared with the session-plane
 * {@link import("./session-types.js").ClientInfo}). This is the single place
 * that bridges the wire name to the public one, so a matched peer is usable
 * against `peers$`/`ClientInfo` without manual field reconciliation.
 */
export function decodePoolMember(raw: Record<string, unknown>): PoolMember {
  const member: PoolMember = { id: raw.id as string };
  if (raw.name !== undefined) member.name = raw.name as string;
  if (raw.role !== undefined) member.role = raw.role as string;
  if (raw.attributes !== undefined) {
    member.meta = raw.attributes as Record<string, unknown>;
  }
  return member;
}

/** Decode a wire member list (pool roster, matched peers) into {@link PoolMember}s. */
export function decodePoolMembers(raw: unknown): PoolMember[] {
  return (raw as Record<string, unknown>[]).map(decodePoolMember);
}

/** Decode a `pool/matched` event payload (§7.9) into a {@link PoolMatchedEvent}. */
export function decodeMatchedEvent(
  pool: string,
  payload: Record<string, unknown>,
): PoolMatchedEvent {
  return { pool, session: payload.session as string, peers: decodePoolMembers(payload.peers) };
}

/** Decode a `pool/proposal` event payload (§7.6) into a {@link PoolProposalEvent}. */
export function decodeProposalEvent(
  pool: string,
  payload: Record<string, unknown>,
): PoolProposalEvent {
  // Wire name is `attributes` (spec §7); exposed as the unified `meta`.
  return {
    pool,
    from: payload.from as string,
    meta: payload.attributes as PoolProposalEvent["meta"],
  };
}

/** Decode a `pool/claim-rejected` event payload (§7.6) into a {@link PoolClaimRejectedEvent}. */
export function decodeClaimRejectedEvent(
  pool: string,
  payload: Record<string, unknown>,
): PoolClaimRejectedEvent {
  return { pool, target: payload.target as string };
}

/** Decode a `pool/assign` response payload (§7.8) into a {@link PoolAssignResult}. */
export function decodeAssignResult(
  pool: string,
  payload: Record<string, unknown> | undefined,
): PoolAssignResult {
  return { pool, matched: (payload?.matched as PoolAssignment[] | undefined) ?? [] };
}
