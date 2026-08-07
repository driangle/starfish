import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import { ConflictError } from "./state_store.js";
import {
  createErrorFrame,
  ERR_PROTOCOL_INVALID_FRAME,
  ERR_PAYLOAD_TOO_LARGE,
  ERR_STATE_INVALID_OP,
  ERR_STATE_CONFLICT,
} from "./errors.js";
import { MAX_STATE_VALUE_SIZE } from "./limits.js";

type StateSetPayload = {
  key: string;
  scope: string;
  op: string;
  value: unknown;
  expectedVersion?: number;
};

type StateGetPayload = {
  key: string;
  scope: string;
};

export function handleStateSet(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  const payload = frame.payload as StateSetPayload | undefined;
  if (!payload || !payload.key || (payload.scope !== "session" && payload.scope !== "self")) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_PROTOCOL_INVALID_FRAME, "state", "set"),
    );
    return;
  }

  const valueSize = JSON.stringify(payload.value ?? null).length;
  if (valueSize > MAX_STATE_VALUE_SIZE) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_PAYLOAD_TOO_LARGE, "state", "set"),
    );
    return;
  }

  const session = hub.getSessionFor(client, frame.header.session!)!;

  let entry;
  try {
    entry = session.state.apply(
      payload.op,
      payload.key,
      payload.scope,
      client.id,
      payload.value,
      payload.expectedVersion,
    );
  } catch (err) {
    if (err instanceof ConflictError) {
      client.sendFrame(
        createErrorFrame(hub.idGen, frame.header.id, ERR_STATE_CONFLICT, "state", "set", {
          key: payload.key,
          expectedVersion: payload.expectedVersion,
          actualVersion: err.actualVersion,
          currentValue: err.currentValue,
        }),
      );
      return;
    }
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_STATE_INVALID_OP, "state", "set"),
    );
    return;
  }

  client.sendFrame({
    header: {
      id: hub.idGen.messageId(),
      resource: "state",
      method: "set",
      kind: "response",
      session: frame.header.session,
      replyTo: frame.header.id,
    },
    payload: {
      status: "ok",
      key: payload.key,
      scope: payload.scope,
      value: entry.value,
      version: entry.version,
    },
  });

  if (payload.scope === "session") {
    // self-scoped values are private and never fanned out (§12.4). Session-scoped
    // delivery is filtered by each connection's per-key subscription set (§12.5).
    session.broadcastStateChanged(
      {
        header: {
          id: hub.idGen.messageId(),
          resource: "state",
          method: "changed",
          kind: "event",
          session: frame.header.session,
        },
        payload: {
          key: payload.key,
          scope: payload.scope,
          op: payload.op,
          value: entry.value,
          version: entry.version,
          updatedBy: client.id,
        },
      },
      payload.key,
      "",
    );
  }
}

export function handleStateGet(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  const payload = frame.payload as StateGetPayload | undefined;
  if (!payload || !payload.key || (payload.scope !== "session" && payload.scope !== "self")) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_PROTOCOL_INVALID_FRAME, "state", "get"),
    );
    return;
  }

  const session = hub.getSessionFor(client, frame.header.session!)!;
  const entry = session.state.get(payload.key, payload.scope, client.id);

  client.sendFrame({
    header: {
      id: hub.idGen.messageId(),
      resource: "state",
      method: "get",
      kind: "response",
      session: frame.header.session,
      replyTo: frame.header.id,
    },
    payload: {
      status: "ok",
      key: payload.key,
      scope: payload.scope,
      value: entry.value,
      version: entry.version,
    },
  });
}
