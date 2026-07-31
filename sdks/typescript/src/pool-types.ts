export type PoolMode = "auto" | "claim" | "mutual" | "propose" | "delegated";

export type PoolRole = "member" | "matchmaker";

export interface PoolMember {
  id: string;
  attributes?: Record<string, unknown>;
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
  attributes?: Record<string, unknown>;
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
  attributes?: Record<string, unknown>;
}

export interface PoolMatchedEvent {
  pool: string;
  session: string;
  peers: PoolMember[];
}
