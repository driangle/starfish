import type { StarfishClientOptions, StarfishFrame } from "./types.js";
import { nextId } from "./id.js";
import { requirePayload, requireString, optionalString, optionalNumber } from "./parse.js";

/**
 * Builds the `hello` handshake payload (§3). A resume hello carries only the
 * resume token — it already binds the connection to its Project (§3.5.1) — so
 * an initial hello instead declares the client identity, capabilities, auth, and
 * (optionally) the requested Project.
 */
export function buildHelloPayload(params: {
  options: StarfishClientOptions;
  resumeToken: string | null;
  project: string | undefined;
}): Record<string, unknown> {
  const { options, resumeToken, project } = params;
  const capabilities = { rtc: !!options.rtc };

  if (resumeToken) {
    return { versions: [1], resumeToken, capabilities };
  }

  const payload: Record<string, unknown> = {
    versions: [1],
    client: {
      name: options.client?.name ?? "starfish-client",
      role: options.client?.role ?? "default",
      meta: options.client?.meta ?? {},
    },
    capabilities,
    auth: options.auth ?? { type: "none" },
  };
  // Omit when undefined — the frame validator rejects undefined values, and the
  // server treats a missing project as "default".
  if (project !== undefined) {
    payload.project = project;
  }
  return payload;
}

/** Wraps {@link buildHelloPayload} in a full `client.hello` request frame. */
export function buildHelloFrame(params: {
  options: StarfishClientOptions;
  resumeToken: string | null;
  project: string | undefined;
}): StarfishFrame {
  return {
    header: {
      v: 1,
      id: nextId("hello"),
      resource: "client",
      method: "hello",
      kind: "request",
      ts: Date.now(),
    },
    payload: buildHelloPayload(params),
  };
}

export interface WelcomeInfo {
  clientId: string;
  resumeToken: string;
  project: string | null;
  heartbeatInterval: number;
  serverTime: number | null;
}

/** Parses the fields a connection adopts from a welcome, keeping prior values as fallback. */
export function parseWelcome(
  welcome: StarfishFrame,
  prev: { project: string | null; heartbeatInterval: number },
): WelcomeInfo {
  const payload = requirePayload(welcome, "Handshake");
  return {
    clientId: requireString(payload, "clientId", "Handshake"),
    resumeToken: requireString(payload, "resumeToken", "Handshake"),
    project: optionalString(payload, "project", "Handshake") ?? prev.project,
    heartbeatInterval:
      optionalNumber(payload, "heartbeatInterval", "Handshake") ?? prev.heartbeatInterval,
    serverTime: optionalNumber(payload, "serverTime", "Handshake") ?? null,
  };
}
