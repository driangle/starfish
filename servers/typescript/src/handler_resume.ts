import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import type { ResumeEntry } from "./resume.js";
import { sendWelcome } from "./welcome.js";

/**
 * Attempt to resume a prior connection from its `resumeToken`. Resumed
 * connections are not re-challenged for auth (§3.4.4) — the token is itself a
 * bearer credential scoped to the resume window. Returns true when the token
 * was recognized and the welcome sent; false when the caller should fall
 * through to a fresh handshake.
 */
export function handleResume(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
  token: string,
  version: number,
): boolean {
  const entry = hub.resumes.restore(token);
  if (!entry) {
    return false;
  }

  restoreClient(client, entry);
  // Re-derive the operating mode from the current store rather than trusting a
  // stale snapshot — a Project may have been provisioned or deleted meanwhile.
  client.projectConfig = hub.store.get(client.project) ?? null;
  hub.registerClient(client);
  rejoinSessions(hub, client, entry);

  const newToken = hub.idGen.resumeToken();
  hub.resumes.registerToken(client, newToken);

  sendWelcome(hub, client, frame, version, {
    clientId: client.id,
    resumed: true,
    resumeToken: newToken,
    sessions: [...client.sessions.keys()],
    pools: [...client.pools],
  });

  return true;
}

function restoreClient(client: Client, entry: ResumeEntry): void {
  Object.assign(client, {
    id: entry.clientId,
    name: entry.name,
    role: entry.role,
    meta: entry.meta,
    project: entry.project,
    rtcCapable: entry.rtcCapable,
    sessions: entry.sessions,
    topics: entry.topics,
    authenticated: true,
    lastActivity: Date.now(),
  });
}

function rejoinSessions(hub: StarfishServer, client: Client, entry: ResumeEntry): void {
  for (const [sessName, instance] of client.sessions) {
    const sess = hub.getSession(sessName, client.project, instance);
    if (!sess) continue;
    sess.addClient(client);
    const topicSet = client.topics.get(sessName);
    if (topicSet) {
      for (const topic of topicSet) sess.subscribe(topic, client);
    }
    const presenceData = entry.presence.get(sessName);
    if (presenceData !== undefined) sess.setPresence(client.id, presenceData);
  }
}
