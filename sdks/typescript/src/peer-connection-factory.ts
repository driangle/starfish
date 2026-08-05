import { StarfishError } from "./types.js";
import type { RTCOptions, RTCPeerConnectionFactory } from "./rtc-types.js";

/**
 * Resolves the peer-connection factory to use: an explicit
 * `rtc.peerConnectionFactory` when provided, otherwise the runtime's global
 * `RTCPeerConnection` (browsers). Throws if neither is available (e.g. Node
 * without a polyfill). Mirrors `createWebSocket` in `websocket-factory.ts`.
 */
export function resolvePeerConnectionFactory(options: RTCOptions): RTCPeerConnectionFactory {
  if (options.peerConnectionFactory) {
    return options.peerConnectionFactory;
  }
  const PC = typeof globalThis !== "undefined" ? (globalThis as any).RTCPeerConnection : undefined;
  if (!PC) {
    throw new StarfishError(
      "NO_RTC",
      "No RTCPeerConnection implementation available. Provide one via rtc.peerConnectionFactory.",
    );
  }
  return (config) => new PC(config);
}
