import type { RTCOptions } from "./rtc-types.js";
import type { ClientIdentity } from "./identity-types.js";

export type * from "./identity-types.js";
export type * from "./media-types.js";
export type * from "./rtc-types.js";
export type * from "./state-types.js";
export type * from "./session-types.js";

// The error model lives in error-types.ts; re-export it here so `./types.js`
// stays the single import surface for the error class and its code unions.
export { StarfishError } from "./error-types.js";
export type { ServerErrorCode, ClientErrorCode, StarfishErrorCode } from "./error-types.js";

export interface DeliveryOptions {
  /**
   * `"reliable"` (default): in-order delivery over the connection's reliable
   * lane — connection-scoped, so frames in flight during a reconnect may be lost
   * and are not retransmitted (spec §5.3). `"unreliable"`: may be dropped.
   * `"latest"`: only the newest value matters; intermediate values may be conflated.
   */
  reliability?: "reliable" | "unreliable" | "latest";
  ordering?: "ordered" | "unordered";
  preferTransport?: "ws" | "rtc" | "auto";
  fallback?: boolean;
  includeSelf?: boolean;
  requireAck?: boolean;
}

export interface HeaderOptions {
  delivery?: DeliveryOptions;
  priority?: "low" | "normal" | "high" | "critical";
  /** Time-to-live in milliseconds; the server drops the frame if it can't be delivered in time. */
  ttl?: number;
  /** Server-clock time (ms) at which receivers should surface the message (§22.3). */
  execAt?: number;
  meta?: Record<string, unknown>;
}

export interface PublishOptions extends HeaderOptions {
  /**
   * Cache this message as the topic's last value and replay it to every future
   * subscriber the moment it subscribes (§8.4). Publish with `retain: true` and
   * a `null` payload to clear the retained value. Because the server holds the
   * cache, a retained publish is always sent over WebSocket regardless of
   * `delivery.preferTransport` — the RTC stream channel retains nothing.
   */
  retain?: boolean;
}

export interface StarfishHeader {
  /**
   * Protocol version. Kept as the terse wire name `v` deliberately — it is a
   * hot, every-frame field shared verbatim across all SDKs and the wire schema,
   * so it is documented here rather than renamed. Currently always `1`.
   */
  v?: 1;
  id: string;
  resource: string;
  method: string;
  kind: "request" | "response" | "event";
  ts?: number;
  session?: string;
  from?: string;
  to?: string | string[];
  topic?: string;
  replyTo?: string;
  // Retained (last-value) topic messages (§8.4). `retain` on an outbound
  // topic/publish asks the server to cache the message; `retained` is set by the
  // server on a delivered topic/message to mark it as a replayed cached value
  // rather than a live publish. Live messages never carry `retained`.
  retain?: boolean;
  retained?: boolean;
  // Transport a frame was delivered over. A local, receive-time annotation set on
  // inbound RTC frames (see rtc-peer-connection) so topic receivers can enforce
  // §17 validation. Never sent to the server: it is undefined on outbound frames,
  // so JSON.stringify omits it and it stays off the wire.
  transport?: "ws" | "rtc";
  delivery?: DeliveryOptions;
  priority?: "low" | "normal" | "high" | "critical";
  /** Time-to-live in milliseconds. */
  ttl?: number;
  /** Server-clock time in milliseconds (§22.3). */
  execAt?: number;
  meta?: Record<string, unknown>;
}

export interface StarfishFrame<P = Record<string, unknown>> {
  header: StarfishHeader;
  payload?: P;
}

/** The result of a successful topic subscription (§8). */
export interface SubscribeResult {
  topic: string;
}

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: any) => void) | null;
  onclose: ((ev: any) => void) | null;
  onmessage: ((ev: any) => void) | null;
  onerror: ((ev: any) => void) | null;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

export interface ReconnectOptions {
  enabled?: boolean;
  maxRetries?: number;
  /** Initial backoff before the first retry, in milliseconds (default 1000). */
  baseDelayMs?: number;
  /** Upper bound on the exponential backoff between retries, in milliseconds (default 30000). */
  maxDelayMs?: number;
}

/**
 * Credentials presented during the handshake (§3.4). The envelope is opaque and
 * extensible, keyed by `type`: the server owns all validation and MAY define
 * custom schemes, so scheme-specific credential fields beyond `token` (e.g.
 * `secret` for `shared-secret`) can be carried alongside it via the index
 * signature. The reserved `type: "none"` (or omitting `auth`) presents no
 * credentials.
 */
export interface AuthOptions {
  type: string;
  token?: string;
  [key: string]: unknown;
}

export interface StarfishClientOptions {
  server: string;
  /**
   * Creates the underlying WebSocket. Optional: defaults to the runtime's global
   * `WebSocket` (browsers). Provide one to run outside a browser (e.g. `ws` in Node).
   */
  webSocketFactory?: WebSocketFactory;
  /**
   * The Project this connection is scoped to (§3.5). All sessions and pools
   * resolve within it. Omit for the reserved `"default"` Project. The effective
   * Project assigned by the server is exposed on `StarfishClient.project`.
   *
   * A Project id that has been provisioned through the control-plane API is
   * *declared* (it owns matchmaking policies and may be locked down); one that
   * has not is *implicit* and behaves permissively, exactly as before (§3.5.2).
   */
  project?: string;
  client?: ClientIdentity;
  auth?: AuthOptions;
  reconnect?: ReconnectOptions;
  rtc?: RTCOptions;
}

export interface EventFilter {
  resource?: string;
  method?: string;
  topic?: string;
  from?: string;
}

export type ConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting";
