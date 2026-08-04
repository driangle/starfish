import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";

export type WelcomePayload = {
  status: string;
  version: number;
  clientId: string;
  project: string;
  resumed?: boolean;
  resumeToken: string;
  resumeTimeout: number;
  serverTime: number;
  heartbeatInterval: number;
  sessionRequired: boolean;
  sessions?: string[];
  pools?: string[];
  rtc?: { iceServers: Array<{ urls: string }> };
  // Topic capabilities (§3.1): this server caches retained (last-value)
  // messages (§8.4) but advertises no message history (§8.5).
  topics: { retain: boolean; history: null };
  // Whether this server requires authentication (§3.4.2). Clients treat a
  // missing `auth` object as `{ required: false }`.
  auth: { required: boolean };
};

/** Build and send a `client/welcome` response. The effective Project (§3.5)
 * is always echoed from the connection. */
export function sendWelcome(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
  version: number,
  extra: Partial<WelcomePayload>,
): void {
  const now = Date.now();
  const welcomePayload: WelcomePayload = {
    status: "ok",
    version,
    clientId: client.id,
    project: client.project,
    resumeToken: "",
    resumeTimeout: hub.config.resumeTimeoutMs,
    serverTime: now,
    heartbeatInterval: hub.config.heartbeatIntervalMs,
    sessionRequired: false,
    topics: { retain: true, history: null },
    auth: { required: hub.config.authenticator.required },
    ...extra,
  };

  if (hub.config.iceServers.length > 0) {
    welcomePayload.rtc = { iceServers: hub.config.iceServers };
  }

  client.sendFrame({
    header: {
      v: 1,
      id: hub.idGen.messageId(),
      resource: "client",
      method: "welcome",
      kind: "response",
      ts: now,
      replyTo: frame.header.id,
    },
    payload: welcomePayload as unknown as Record<string, unknown>,
  });
}
