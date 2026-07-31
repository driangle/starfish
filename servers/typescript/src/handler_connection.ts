import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import type { ResumeEntry } from "./resume.js";
import {
  createErrorFrame,
  ERR_PAYLOAD_TOO_LARGE,
  ERR_PROJECT_FORBIDDEN,
  ERR_PROTOCOL_UNSUPPORTED_VERSION,
} from "./errors.js";
import { MAX_CLIENT_META_SIZE } from "./limits.js";
import { DEFAULT_PROJECT } from "./keys.js";
import type { HelloAuth } from "./auth.js";
import { sendWelcome } from "./welcome.js";

const SUPPORTED_VERSIONS = [1];

type HelloPayload = {
  versions?: number[];
  project?: string;
  client?: { name?: string; role?: string; meta?: unknown };
  capabilities?: { rtc?: boolean };
  resumeToken?: string;
  auth?: HelloAuth;
};

function negotiateVersion(clientVersions: number[]): number | undefined {
  // A client that offers no versions (e.g. a resume hello) is accepted at the
  // default supported version for backwards compatibility.
  if (clientVersions.length === 0) return SUPPORTED_VERSIONS[0];
  for (const v of clientVersions) {
    if (SUPPORTED_VERSIONS.includes(v)) return v;
  }
  return undefined;
}

export function handleClientHello(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
): void {
  const payload = (frame.payload ?? {}) as HelloPayload;

  const clientVersions = payload.versions ?? [];
  const negotiated = negotiateVersion(clientVersions);
  if (negotiated === undefined) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_PROTOCOL_UNSUPPORTED_VERSION, "client", "welcome"),
    );
    return;
  }

  if (payload.resumeToken) {
    const resumed = handleResume(hub, client, frame, payload.resumeToken, negotiated);
    if (resumed) return;
  }

  handleFreshHello(hub, client, frame, payload, negotiated);
}

function handleResume(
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

function handleFreshHello(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
  payload: HelloPayload,
  version: number,
): void {
  // Resolve the effective Project and enforce auth policy (§3.4.6, §3.5). The
  // authenticator may honor, override, or reject the declared Project.
  const declaredExplicit = typeof payload.project === "string" && payload.project !== "";
  const declaredProject = payload.project || DEFAULT_PROJECT;
  const authResult = hub.config.authenticator.authenticate({
    auth: payload.auth,
    project: declaredProject,
  });
  if (!authResult.ok) {
    client.sendFrame(createErrorFrame(hub.idGen, frame.header.id, authResult.code, "client", "welcome"));
    return;
  }

  // Credential → Project binding (§3.4.6, §26.3): a credential that maps to a
  // Project via its `keys` is authoritative and overrides the declared value; a
  // client that explicitly declared a different Project is rejected.
  let effectiveProject = authResult.project || DEFAULT_PROJECT;
  const bound = hub.store.findByKey(payload.auth);
  if (bound) {
    if (declaredExplicit && declaredProject !== bound.id) {
      client.sendFrame(createErrorFrame(hub.idGen, frame.header.id, ERR_PROJECT_FORBIDDEN, "client", "welcome"));
      return;
    }
    effectiveProject = bound.id;
  }

  const clientId = hub.idGen.clientId();
  const resumeToken = hub.idGen.resumeToken();

  client.id = clientId;
  client.project = effectiveProject;
  // Found in the store → declared (policy-bearing); absent → implicit (§3.5.2).
  client.projectConfig = hub.store.get(effectiveProject) ?? null;
  if (payload.client) {
    if (payload.client.meta !== undefined) {
      const metaSize = JSON.stringify(payload.client.meta).length;
      if (metaSize > MAX_CLIENT_META_SIZE) {
        client.sendFrame(createErrorFrame(hub.idGen, frame.header.id, ERR_PAYLOAD_TOO_LARGE, "client", "welcome"));
        return;
      }
    }
    client.name = payload.client.name ?? "";
    client.role = payload.client.role ?? "";
    client.meta = payload.client.meta;
  }
  if (payload.capabilities) {
    client.rtcCapable = payload.capabilities.rtc === true;
  }
  client.authenticated = true;
  client.lastActivity = Date.now();

  hub.registerClient(client);
  hub.resumes.registerToken(client, resumeToken);

  sendWelcome(hub, client, frame, version, {
    clientId,
    resumeToken,
    sessionRequired: true,
  });
}

function restoreClient(client: Client, entry: ResumeEntry): void {
  Object.assign(client, {
    id: entry.clientId, name: entry.name, role: entry.role, meta: entry.meta,
    project: entry.project, rtcCapable: entry.rtcCapable,
    sessions: entry.sessions, topics: entry.topics,
    authenticated: true, lastActivity: Date.now(),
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
