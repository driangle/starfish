import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import {
  createErrorFrame,
  ERR_POOL_TARGET_NOT_FOUND,
  ERR_POOL_MODE_MISMATCH,
  ERR_POOL_ROLE_REQUIRED,
  ERR_POOL_INVALID_GROUP,
} from "./errors.js";
import { resolvePool, requirePoolMember, sendMatchedToGroup } from "./pool_broadcast.js";

export function handlePoolAssign(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  const pool = resolvePool(hub, client, frame);
  if (!pool) return;
  if (!requirePoolMember(pool, hub, client, frame)) return;

  if (pool.mode !== "delegated") {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_POOL_MODE_MISMATCH, "pool", "assign"),
    );
    return;
  }
  if (!pool.isMatchmaker(client.id)) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_POOL_ROLE_REQUIRED, "pool", "assign"),
    );
    return;
  }

  const groups = (frame.payload as { groups?: string[][] } | undefined)?.groups;
  if (!groups || !Array.isArray(groups)) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_POOL_INVALID_GROUP, "pool", "assign"),
    );
    return;
  }

  for (const group of groups) {
    if (group.length !== pool.groupSize) {
      client.sendFrame(
        createErrorFrame(hub.idGen, frame.header.id, ERR_POOL_INVALID_GROUP, "pool", "assign"),
      );
      return;
    }
    for (const memberId of group) {
      if (!pool.hasMember(memberId)) {
        client.sendFrame(
          createErrorFrame(hub.idGen, frame.header.id, ERR_POOL_TARGET_NOT_FOUND, "pool", "assign"),
        );
        return;
      }
    }
  }

  const matched: { group: string[]; session: string }[] = [];
  for (const group of groups) {
    const result = pool.executeMatch(group, hub.idGen);
    sendMatchedToGroup(hub, result, pool.name);
    matched.push({ group, session: result.session });

    for (const memberId of group) {
      client.sendFrame({
        header: {
          id: hub.idGen.messageId(),
          resource: "pool",
          method: "member-left",
          kind: "event",
        },
        payload: { pool: pool.name, memberId, reason: "matched" },
      });
      hub.getClient(memberId)?.pools.delete(pool.name);
    }
  }

  client.sendFrame({
    header: {
      id: hub.idGen.messageId(),
      resource: "pool",
      method: "assign",
      kind: "response",
      replyTo: frame.header.id,
    },
    payload: { status: "ok", pool: pool.name, matched },
  });

  if (pool.isEmpty) hub.removePool(pool.name);
}
