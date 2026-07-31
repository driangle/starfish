/**
 * Project store (protocol spec §26, §3.5.2).
 *
 * A Project is the durable, developer-declared configuration object that owns
 * matchmaking policies, credential bindings, and a lockdown flag. Unlike
 * sessions and pools (ephemeral, minted on the data plane), Project records are
 * provisioned ahead of time through the control-plane API and persist across
 * sessions.
 *
 * The store is the pluggable seam: the shipped default is fully in-memory; a
 * durable backend is an alternative implementation of the `ProjectStore`
 * interface. The server decides a connection's operating mode by looking up its
 * resolved Project id here — found → declared (policy-bearing), missing →
 * implicit (permissive, today's behavior). The reserved `"default"` Project is
 * always implicit and can never be provisioned.
 */

import { DEFAULT_PROJECT } from "./keys.js";
import type { PoolMode } from "./pool.js";
import type { HelloAuth } from "./auth.js";

/** A pre-declared pool (§26.4): the config a client used to pass on `pool/enter`,
 * declared server-side so clients reference it by name. */
export type MatchmakingPolicy = {
  name: string;
  mode: PoolMode;
  groupSize: number;
  default?: boolean;
  filter?: Record<string, unknown>;
};

/** A credential binding (§3.4 envelope shape) that resolves to a Project (§3.4.6). */
export type ProjectKey = { type?: string } & Record<string, unknown>;

/** Durable, developer-declared Project configuration (§26.3). */
export type ProjectConfig = {
  id: string;
  displayName?: string;
  lockdown: boolean;
  keys: ProjectKey[];
  policies: MatchmakingPolicy[];
};

/** Fields a client may supply when provisioning a Project; the store fills in
 * defaults for anything omitted. `id` is immutable and set only on create. */
export type ProjectInput = {
  id: string;
  displayName?: string;
  lockdown?: boolean;
  keys?: ProjectKey[];
  policies?: MatchmakingPolicy[];
};

/** Fields updatable via `PATCH` (§26.1); `id` is immutable. */
export type ProjectPatch = Partial<Omit<ProjectInput, "id">>;

export type CreateResult =
  | { ok: true; project: ProjectConfig }
  | { ok: false; reason: "reserved" | "conflict" };

export interface ProjectStore {
  create(input: ProjectInput): CreateResult;
  get(id: string): ProjectConfig | undefined;
  list(): ProjectConfig[];
  update(id: string, patch: ProjectPatch): ProjectConfig | undefined;
  delete(id: string): boolean;
  /** Resolve the Project a credential binds to via its `keys` (§3.4.6), if any. */
  findByKey(auth: HelloAuth | undefined): ProjectConfig | undefined;
}

/** In-memory `ProjectStore` — the default, suitable for local development. */
export class InMemoryProjectStore implements ProjectStore {
  private projects = new Map<string, ProjectConfig>();

  create(input: ProjectInput): CreateResult {
    if (input.id === DEFAULT_PROJECT) return { ok: false, reason: "reserved" };
    if (this.projects.has(input.id)) return { ok: false, reason: "conflict" };

    const project = normalize(input);
    this.projects.set(project.id, project);
    return { ok: true, project };
  }

  get(id: string): ProjectConfig | undefined {
    return this.projects.get(id);
  }

  list(): ProjectConfig[] {
    return [...this.projects.values()];
  }

  update(id: string, patch: ProjectPatch): ProjectConfig | undefined {
    const existing = this.projects.get(id);
    if (!existing) return undefined;

    // `id` is immutable; everything else is replaced when present in the patch.
    const updated = normalize({
      id: existing.id,
      displayName: patch.displayName ?? existing.displayName,
      lockdown: patch.lockdown ?? existing.lockdown,
      keys: patch.keys ?? existing.keys,
      policies: patch.policies ?? existing.policies,
    });
    this.projects.set(id, updated);
    return updated;
  }

  delete(id: string): boolean {
    return this.projects.delete(id);
  }

  findByKey(auth: HelloAuth | undefined): ProjectConfig | undefined {
    if (!auth) return undefined;
    for (const project of this.projects.values()) {
      if (project.keys.some((key) => keyMatches(key, auth))) return project;
    }
    return undefined;
  }
}

/** Fill in defaults so a stored Project always has concrete `keys`/`policies`. */
function normalize(input: ProjectInput): ProjectConfig {
  const project: ProjectConfig = {
    id: input.id,
    lockdown: input.lockdown ?? false,
    keys: input.keys ?? [],
    policies: input.policies ?? [],
  };
  if (input.displayName !== undefined) project.displayName = input.displayName;
  return project;
}

/** Minimal credential match: every field declared on the key must equal the
 * presented `auth`. The spec defines only the binding point, not the validation
 * algorithm (§3.4.6), so this is a plain shared-secret-style equality check. */
function keyMatches(key: ProjectKey, auth: HelloAuth): boolean {
  return Object.entries(key).every(([field, value]) => auth[field] === value);
}

/** The Project's `default: true` policy, if one is declared (§26.4). */
export function defaultPolicy(project: ProjectConfig): MatchmakingPolicy | undefined {
  return project.policies.find((p) => p.default === true);
}

/** A policy declared on the Project by name (§26.4). */
export function findPolicy(project: ProjectConfig, name: string): MatchmakingPolicy | undefined {
  return project.policies.find((p) => p.name === name);
}
