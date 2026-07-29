import { MAX_WS_MESSAGE_SIZE } from "./limits.js";
import { AllowAllAuthenticator, type Authenticator } from "./auth.js";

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
   * Resolves the effective namespace for a connection and enforces any auth
   * policy (§3.4, §3.5). Defaults to allow-all: no credentials, declared
   * namespace honored. Supply a custom implementation to require credentials
   * or derive the namespace from them.
   */
  authenticator: Authenticator;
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
  };
}
