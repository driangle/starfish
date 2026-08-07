import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import type { Pool, PoolMode } from "./pool.js";
import {
  createErrorFrame,
  ERR_POOL_NOT_FOUND,
  ERR_POOL_POLICY_NOT_FOUND,
  ERR_POOL_POLICY_REQUIRED,
  ERR_PROJECT_LOCKDOWN,
} from "./errors.js";
import { defaultPolicy, findPolicy } from "./project_store.js";
import {
  resolvePool,
  requirePoolMember,
  broadcastMemberJoined,
  broadcastMemberLeft,
  sendMatchedToGroup,
} from "./pool_broadcast.js";

type PoolEnterPayload = {
  policy?: string;
  pool?: string;
  create?: boolean;
  mode?: PoolMode;
  groupSize?: number;
  role?: string;
  attributes?: Record<string, unknown>;
  filter?: Record<string, unknown>;
};

export function handlePoolEnter(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  const payload = (frame.payload ?? {}) as PoolEnterPayload;

  // Two forms (§7.3): policy-based (a declared policy owns the config) and ad-hoc
  // (the client names the pool and supplies its config). Naming a `pool` selects
  // the ad-hoc form; anything else is policy-based.
  if (payload.pool === undefined) {
    enterByPolicy(hub, client, frame, payload);
    return;
  }
  enterAdHoc(hub, client, frame, payload);
}

/** Policy-based entry (§7.3, §7.12): reference a declared policy by name, or omit
 * it for the Project's default. The policy owns mode/groupSize/filter. */
function enterByPolicy(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
  payload: PoolEnterPayload,
): void {
  // Policies are only meaningful in declared Projects; an implicit Project has
  // none, so any policy reference resolves to "not found" / "required".
  const config = client.projectConfig;
  const policy = payload.policy
    ? config && findPolicy(config, payload.policy)
    : config && defaultPolicy(config);

  if (!policy) {
    const code = payload.policy ? ERR_POOL_POLICY_NOT_FOUND : ERR_POOL_POLICY_REQUIRED;
    client.sendFrame(createErrorFrame(hub.idGen, frame.header.id, code, "pool", "enter"));
    return;
  }

  const pool = hub.getOrCreatePool(policy.name, policy.mode, policy.groupSize, client.project);
  admitMember(hub, client, frame, pool, {
    role: payload.role,
    attributes: payload.attributes,
    filter: policy.filter,
  });
}

/** Ad-hoc entry (§7.3): the client names the pool and supplies its own config.
 * Rejected in a lockdown Project, where only declared policies may be used. */
function enterAdHoc(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
  payload: PoolEnterPayload,
): void {
  if (client.projectConfig?.lockdown) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_PROJECT_LOCKDOWN, "pool", "enter"),
    );
    return;
  }

  const poolName = payload.pool;
  if (!poolName) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_POOL_NOT_FOUND, "pool", "enter"),
    );
    return;
  }

  let pool = hub.getPool(poolName, client.project);
  if (!pool) {
    if (!(payload.create ?? false)) {
      client.sendFrame(
        createErrorFrame(hub.idGen, frame.header.id, ERR_POOL_NOT_FOUND, "pool", "enter"),
      );
      return;
    }
    pool = hub.getOrCreatePool(
      poolName,
      payload.mode ?? "auto",
      payload.groupSize ?? 2,
      client.project,
    );
  }

  admitMember(hub, client, frame, pool, {
    role: payload.role,
    attributes: payload.attributes,
    filter: payload.filter,
  });
}

/** Shared tail for both entry forms: register the member, reply, announce, and
 * run an auto-match if the pool is in auto mode. */
function admitMember(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
  pool: Pool,
  member: { role?: string; attributes?: Record<string, unknown>; filter?: Record<string, unknown> },
): void {
  const attributes = member.attributes ?? {};
  pool.addMember(client.id, member.role ?? "member", attributes, member.filter);
  client.pools.add(pool.name);

  const enteredPayload: Record<string, unknown> = {
    status: "ok",
    pool: pool.name,
    mode: pool.mode,
    groupSize: pool.groupSize,
  };
  if (pool.isClaimBased()) {
    enteredPayload.members = pool.getMemberList(client.id);
  }

  client.sendFrame({
    header: {
      id: hub.idGen.messageId(),
      resource: "pool",
      method: "enter",
      kind: "response",
      replyTo: frame.header.id,
    },
    payload: enteredPayload,
  });

  broadcastMemberJoined(hub, pool, client.id, attributes);

  if (pool.mode === "auto") {
    const result = pool.tryAutoMatch(hub.idGen);
    if (result) sendMatchedToGroup(hub, result, pool.name);
  }
}

export function handlePoolLeave(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  const pool = resolvePool(hub, client, frame);
  if (!pool) return;
  if (!requirePoolMember(pool, hub, client, frame)) return;

  broadcastMemberLeft(hub, pool, client.id, "left");
  pool.removeMember(client.id);
  client.pools.delete(pool.name);

  if (pool.isEmpty) hub.removePool(pool.name, client.project);
}
