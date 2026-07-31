import { MAX_WS_MESSAGE_SIZE } from "./limits.js";
import { AllowAllAuthenticator, type Authenticator } from "./auth.js";
import { InMemoryProjectStore, type ProjectStore } from "./project_store.js";

export type ICEServer = {
  urls: string;
};

export type StarfishConfig = {
  port: number;
  heartbeatIntervalMs: number;
  heartbeatTimeoutMs: number;
  resumeTimeoutMs: number;
  maxWsMessageSize: number;
  iceServers: ICEServer[];
  /**
   * Resolves the effective Project for a connection and enforces any auth
   * policy (§3.4, §3.5). Defaults to allow-all: no credentials, declared
   * Project honored. Supply a custom implementation to require credentials or
   * derive the Project from them.
   */
  authenticator: Authenticator;
  /**
   * Durable store of provisioned Projects (§26). Referenced Projects found here
   * operate in declared mode (policies + lockdown); those absent are implicit.
   * Defaults to in-memory.
   */
  projectStore: ProjectStore;
  /**
   * Management (admin) key guarding the control-plane API (§26.2), presented as
   * `Authorization: Bearer <mgmt-key>`. When unset, the control plane is not
   * exposed (a pure zero-config data-plane deployment).
   */
  managementKey?: string;
};

export function defaultConfig(): StarfishConfig {
  return {
    port: 8080,
    heartbeatIntervalMs: 15_000,
    heartbeatTimeoutMs: 30_000,
    resumeTimeoutMs: 30_000,
    maxWsMessageSize: MAX_WS_MESSAGE_SIZE,
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    authenticator: new AllowAllAuthenticator(),
    projectStore: new InMemoryProjectStore(),
  };
}
