import { StarfishError, type StarfishClientOptions, type WebSocketLike } from "./types.js";

/**
 * Resolves the WebSocket implementation to use: an explicit `options.ws` factory
 * when provided, otherwise the runtime's global `WebSocket`. Throws if neither is
 * available (e.g. Node without a polyfill).
 */
export function createWebSocket(options: StarfishClientOptions): WebSocketLike {
  if (options.ws) {
    return options.ws(options.server);
  }
  const WS = typeof globalThis !== "undefined" ? (globalThis as any).WebSocket : undefined;
  if (!WS) {
    throw new StarfishError(
      "NO_WEBSOCKET",
      "No WebSocket implementation available. Provide one via options.ws.",
    );
  }
  return new WS(options.server) as WebSocketLike;
}
