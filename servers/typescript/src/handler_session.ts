import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import { buildJoinSnapshot } from "./join_snapshot.js";
import {
  createErrorFrame,
  ERR_PROJECT_LOCKDOWN,
  ERR_PROTOCOL_INVALID_FRAME,
  ERR_SESSION_AMBIGUOUS_INSTANCE,
  ERR_SESSION_NOT_FOUND,
} from "./errors.js";
import { DEFAULT_INSTANCE } from "./keys.js";

type HandlerFunc = (client: Client, frame: StarfishFrame) => void;

type JoinPayload = {
  create?: boolean;
  instance?: string;
  name?: string;
  role?: string;
  meta?: unknown;
  snapshot?: { state?: "none" | "manifest" | "values" };
};

export function requireSession(hub: StarfishServer, fn: HandlerFunc): HandlerFunc {
  return (client: Client, frame: StarfishFrame) => {
    if (!frame.header.session || !client.sessions.has(frame.header.session)) {
      client.sendFrame(
        createErrorFrame(
          hub.idGen,
          frame.header.id,
          ERR_SESSION_NOT_FOUND,
          frame.header.resource,
          frame.header.method,
        ),
      );
      return;
    }
    fn(client, frame);
  };
}

export function handleSessionJoin(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  if (!frame.header.session) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_PROTOCOL_INVALID_FRAME, "session", "join"),
    );
    return;
  }

  const payload = (frame.payload ?? {}) as JoinPayload;
  const name = frame.header.session;
  const instance = payload.instance || DEFAULT_INSTANCE;

  // A connection routes subsequent frames by session name (header.session), so
  // it cannot hold two instances of the same name at once (§6.1).
  const existingInstance = client.sessions.get(name);
  if (existingInstance !== undefined && existingInstance !== instance) {
    client.sendFrame(
      createErrorFrame(
        hub.idGen,
        frame.header.id,
        ERR_SESSION_AMBIGUOUS_INSTANCE,
        "session",
        "join",
      ),
    );
    return;
  }

  let session = hub.getSession(name, client.project, instance);
  if (!session) {
    if (!payload.create) {
      client.sendFrame(
        createErrorFrame(hub.idGen, frame.header.id, ERR_SESSION_NOT_FOUND, "session", "join"),
      );
      return;
    }
    // Ad-hoc creation is forbidden in a lockdown Project (§3.5.2, §6.2); only
    // sessions minted by a declared policy may be joined.
    if (client.projectConfig?.lockdown) {
      client.sendFrame(
        createErrorFrame(hub.idGen, frame.header.id, ERR_PROJECT_LOCKDOWN, "session", "join"),
      );
      return;
    }
    session = hub.getOrCreateSession(name, client.project, instance);
  }

  const clients = session.addClient(client);
  client.sessions.set(name, instance);

  if (payload.name) client.name = payload.name;
  if (payload.role) client.role = payload.role;
  if (payload.meta !== undefined) client.meta = payload.meta;

  // Presence sync-on-join (§6.5): attach each peer's current presence to its
  // client-list entry, omitting it when the peer has none.
  for (const info of clients) {
    const presence = session.getPresence(info.id);
    if (presence !== undefined) info.presence = presence;
  }

  const responsePayload: Record<string, unknown> = {
    status: "ok",
    clientId: client.id,
    clients,
  };
  const snapshot = buildJoinSnapshot(session, payload.snapshot?.state);
  if (snapshot) responsePayload.snapshot = snapshot;

  client.sendFrame({
    header: {
      id: hub.idGen.messageId(),
      resource: "session",
      method: "join",
      kind: "response",
      session: frame.header.session,
      replyTo: frame.header.id,
    },
    payload: responsePayload,
  });

  session.broadcast(
    {
      header: {
        id: hub.idGen.messageId(),
        resource: "session",
        method: "connected",
        kind: "event",
        session: frame.header.session,
      },
      payload: { client: client.info() },
    },
    client.id,
  );
}

export function handleSessionLeave(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
): void {
  if (!frame.header.session) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_PROTOCOL_INVALID_FRAME, "session", "leave"),
    );
    return;
  }

  if (!client.sessions.has(frame.header.session)) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_SESSION_NOT_FOUND, "session", "leave"),
    );
    return;
  }

  removeClientFromSession(hub, client, frame.header.session, "left");

  client.sendFrame({
    header: {
      id: hub.idGen.messageId(),
      resource: "session",
      method: "leave",
      kind: "response",
      session: frame.header.session,
      replyTo: frame.header.id,
    },
    payload: { status: "ok" },
  });
}

export function removeClientFromSession(
  hub: StarfishServer,
  client: Client,
  sessionName: string,
  reason: string,
): void {
  const instance = client.sessions.get(sessionName);
  const session = hub.getSessionFor(client, sessionName);
  client.sessions.delete(sessionName);
  if (!session || instance === undefined) return;

  const empty = session.removeClient(client.id);

  session.broadcast({
    header: {
      id: hub.idGen.messageId(),
      resource: "session",
      method: "disconnected",
      kind: "event",
      session: sessionName,
    },
    payload: { clientId: client.id, reason },
  });

  if (empty) {
    hub.removeSession(sessionName, client.project, instance);
  }
}
