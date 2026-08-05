import type { PoolEnterOptions, PoolPolicyEnterOptions } from "./pool-types.js";
import { requireIdentifier, requireGroupSize } from "./identifiers.js";

export interface EnterRequest {
  payload: Record<string, unknown>;
  /**
   * Pool name to optimistically route events to; `null` when a default-policy
   * entry hides the pool name until the server response resolves it.
   */
  optimisticPool: string | null;
}

/**
 * Ad-hoc (legacy) enter: the client names the pool and supplies its config
 * (§7.3). Only defined fields are included — the frame serializer rejects
 * explicit `undefined` values.
 */
export function buildAdHocEnter(poolName: string, options: PoolEnterOptions): EnterRequest {
  requireIdentifier(poolName, "Pool name");
  requireGroupSize(options.groupSize, "groupSize");

  const payload: Record<string, unknown> = { pool: poolName, groupSize: options.groupSize };
  if (options.mode !== undefined) payload.mode = options.mode;
  if (options.role !== undefined) payload.role = options.role;
  // The pool plane carries participant metadata as `attributes` on the wire
  // (spec §7); the SDK exposes it as the unified `meta`.
  if (options.meta !== undefined) payload.attributes = options.meta;
  if (options.filter !== undefined) payload.filter = options.filter;
  if (options.create !== undefined) payload.create = options.create;

  return { payload, optimisticPool: poolName };
}

/**
 * Policy-based enter: reference a declared policy by name (or omit it for the
 * Project's default policy). The policy owns `mode`/`groupSize`/`filter`, so the
 * client cannot set them (§26.4).
 */
export function buildPolicyEnter(options: PoolPolicyEnterOptions): EnterRequest {
  const payload: Record<string, unknown> = {};
  if (options.policy !== undefined) {
    requireIdentifier(options.policy, "Policy name");
    payload.policy = options.policy;
  }
  if (options.role !== undefined) payload.role = options.role;
  // Wire name is `attributes` in the pool plane (spec §7); SDK exposes `meta`.
  if (options.meta !== undefined) payload.attributes = options.meta;

  // A named policy is the declared pool's name; a default-policy entry has no
  // name yet, so leave currentPool unset until the response resolves it.
  return { payload, optimisticPool: options.policy ?? null };
}
