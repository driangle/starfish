import WebSocket from "ws";
import { StarfishClient } from "../src/index.js";
import type { WebSocketLike } from "../src/index.js";

export const SERVER_URL = process.env.STARFISH_SERVER_URL ?? "ws://localhost:8080/starfish";

let counter = 0;
const workerId = Math.random().toString(36).slice(2, 8);

export function uniqueSession(): string {
  return `sdk-test-${workerId}-${Date.now()}-${++counter}`;
}

export function uniqueProject(): string {
  return `proj-${workerId}-${Date.now()}-${++counter}`;
}

export function createClient(name = "sdk-test", project?: string): StarfishClient {
  return new StarfishClient({
    server: SERVER_URL,
    webSocketFactory: (url) => new WebSocket(url) as unknown as WebSocketLike,
    project,
    client: { name, role: "test" },
    auth: { type: "none" },
    reconnect: { enabled: false },
  });
}

/**
 * Management key for the control-plane API (§26.2). Set by the SDK integration
 * runner when it starts the TypeScript server with `--mgmt-key`. When unset the
 * control plane is not exposed (e.g. the Go/Python servers, or a bare server),
 * so policy-provisioning tests skip — see `hasControlPlane`.
 */
export const MGMT_KEY = process.env.STARFISH_MGMT_KEY;

/** True when the server exposes the control-plane API for provisioning Projects. */
export const hasControlPlane = Boolean(MGMT_KEY);

/** A matchmaking policy declared on a Project (§26.4). */
export interface MatchmakingPolicyInput {
  name: string;
  mode: "auto" | "claim" | "mutual" | "propose" | "delegated";
  groupSize: number;
  default?: boolean;
  filter?: Record<string, unknown>;
}

/** The control-plane base URL derived from the data-plane WebSocket URL. */
function adminBaseUrl(): string {
  const url = new URL(SERVER_URL);
  const scheme = url.protocol === "wss:" ? "https:" : "http:";
  return `${scheme}//${url.host}`;
}

/**
 * Provision a declared Project with matchmaking policies via the control-plane
 * admin API (§26). Requires the server to expose the control plane (see
 * `hasControlPlane`). Resolves true on success (HTTP 201), false otherwise so
 * callers can skip gracefully.
 */
export async function provisionProject(
  id: string,
  policies: MatchmakingPolicyInput[],
): Promise<boolean> {
  if (!MGMT_KEY) return false;
  const res = await fetch(`${adminBaseUrl()}/admin/projects`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${MGMT_KEY}`,
    },
    body: JSON.stringify({ id, policies }),
  });
  return res.status === 201;
}
