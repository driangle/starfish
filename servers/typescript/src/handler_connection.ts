import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import {
  createErrorFrame,
  ERR_AUTH_FAILED,
  ERR_PAYLOAD_TOO_LARGE,
  ERR_PROJECT_FORBIDDEN,
  ERR_PROTOCOL_UNSUPPORTED_VERSION,
} from "./errors.js";
import { MAX_CLIENT_META_SIZE } from "./limits.js";
import { DEFAULT_PROJECT } from "./keys.js";
import type { AuthResult, HelloAuth } from "./auth.js";
import { sendWelcome } from "./welcome.js";
import { handleResume } from "./handler_resume.js";

const SUPPORTED_VERSIONS = [1];

type HelloPayload = {
  versions?: number[];
  project?: string;
  client?: { name?: string; role?: string; meta?: unknown };
  capabilities?: { rtc?: boolean };
  resumeToken?: string;
  auth?: HelloAuth;
};

function isPromise<T>(value: T | Promise<T>): value is Promise<T> {
  return typeof (value as { then?: unknown } | null)?.then === "function";
}

function negotiateVersion(clientVersions: number[]): number | undefined {
  // A client that offers no versions (e.g. a resume hello) is accepted at the
  // default supported version for backwards compatibility.
  if (clientVersions.length === 0) return SUPPORTED_VERSIONS[0];
  for (const v of clientVersions) {
    if (SUPPORTED_VERSIONS.includes(v)) return v;
  }
  return undefined;
}

export function handleClientHello(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  const payload = (frame.payload ?? {}) as HelloPayload;

  const clientVersions = payload.versions ?? [];
  const negotiated = negotiateVersion(clientVersions);
  if (negotiated === undefined) {
    client.sendFrame(
      createErrorFrame(
        hub.idGen,
        frame.header.id,
        ERR_PROTOCOL_UNSUPPORTED_VERSION,
        "client",
        "welcome",
      ),
    );
    return;
  }

  if (payload.resumeToken) {
    const resumed = handleResume(hub, client, frame, payload.resumeToken, negotiated);
    if (resumed) return;
  }

  handleFreshHello(hub, client, frame, payload, negotiated);
}

function handleFreshHello(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
  payload: HelloPayload,
  version: number,
): void {
  // Resolve the effective Project and enforce auth policy (§3.4.6, §3.5). The
  // authenticator may honor, override, or reject the declared Project, and may
  // be sync or async.
  const declaredProject = payload.project || DEFAULT_PROJECT;
  const result = hub.config.authenticator.authenticate({
    auth: payload.auth,
    project: declaredProject,
  });

  if (isPromise(result)) {
    // Async authenticator: finish the handshake once it resolves so dispatch
    // stays synchronous. The welcome (or rejection) still goes out via
    // sendFrame. A rejected promise is treated as a failed credential rather
    // than tearing down the connection.
    void result.then(
      (authResult) => completeFreshHello(hub, client, frame, payload, version, authResult),
      () =>
        client.sendFrame(
          createErrorFrame(hub.idGen, frame.header.id, ERR_AUTH_FAILED, "client", "welcome"),
        ),
    );
    return;
  }

  completeFreshHello(hub, client, frame, payload, version, result);
}

function completeFreshHello(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
  payload: HelloPayload,
  version: number,
  authResult: AuthResult,
): void {
  if (!authResult.ok) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, authResult.code, "client", "welcome"),
    );
    return;
  }

  const declaredExplicit = typeof payload.project === "string" && payload.project !== "";
  const declaredProject = payload.project || DEFAULT_PROJECT;

  // Credential → Project binding (§3.4.6, §26.3): a credential that maps to a
  // Project via its `keys` is authoritative and overrides the declared value; a
  // client that explicitly declared a different Project is rejected.
  let effectiveProject = authResult.project || DEFAULT_PROJECT;
  const bound = hub.store.findByKey(payload.auth);
  if (bound) {
    if (declaredExplicit && declaredProject !== bound.id) {
      client.sendFrame(
        createErrorFrame(hub.idGen, frame.header.id, ERR_PROJECT_FORBIDDEN, "client", "welcome"),
      );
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
        client.sendFrame(
          createErrorFrame(hub.idGen, frame.header.id, ERR_PAYLOAD_TOO_LARGE, "client", "welcome"),
        );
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
