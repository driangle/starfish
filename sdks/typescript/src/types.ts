import type { RTCOptions } from "./rtc-types.js";

export type * from "./media-types.js";
export type * from "./rtc-types.js";
export type * from "./state-types.js";
export type * from "./session-types.js";

/**
 * The structured error codes a Starfish server can return on the data plane
 * (§20.2). `StarfishError.code` is a plain `string` (the SDK also raises its own
 * client-side codes like `NO_SESSION`), but this union names the known
 * server-originated codes so consumers can branch on them type-safely:
 *
 * ```ts
 * if (err instanceof StarfishError && err.code === "project.lockdown") { … }
 * ```
 *
 * Provisioning (control-plane) errors are HTTP status codes, not these codes,
 * and are never surfaced through `StarfishError`.
 */
export type ServerErrorCode =
  | "auth.required"
  | "auth.failed"
  | "project.forbidden"
  | "project.not_found"
  | "project.lockdown"
  | "session.not_found"
  | "session.ambiguous_instance"
  | "client.not_found"
  | "topic.invalid"
  | "topic.not_subscribed"
  | "transport.unavailable"
  | "rtc.failed"
  | "state.invalid_op"
  | "state.conflict"
  | "state.invalid_subscription"
  | "pool.not_found"
  | "pool.not_member"
  | "pool.target_not_found"
  | "pool.mode_mismatch"
  | "pool.role_required"
  | "pool.invalid_group"
  | "pool.policy_not_found"
  | "pool.policy_required"
  | "payload.too_large"
  | "protocol.invalid_frame"
  | "protocol.unsupported_version"
  | "internal_error";

export class StarfishError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly resource?: string,
    public readonly retry?: boolean,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "StarfishError";
  }
}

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
  ttl?: number;
  /** Server-clock time at which receivers should surface the message (§22.3). */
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
  ttl?: number;
  execAt?: number;
  meta?: Record<string, unknown>;
}

export interface StarfishFrame {
  header: StarfishHeader;
  payload?: Record<string, unknown>;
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
  baseDelay?: number;
  maxDelay?: number;
}

export interface ClientIdentity {
  name?: string;
  role?: string;
  meta?: Record<string, unknown>;
}

export interface StarfishClientOptions {
  server: string;
  ws?: WebSocketFactory;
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
  /**
   * Credentials presented during the handshake (§3.4). The `auth` envelope is
   * opaque and extensible, keyed by `type`: the server owns all validation and
   * MAY define custom schemes, so scheme-specific credential fields beyond
   * `token` (e.g. `secret` for `shared-secret`) can be carried alongside it.
   * The reserved `type: "none"` (or omitting `auth`) presents no credentials.
   */
  auth?: { type: string; token?: string } & Record<string, unknown>;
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
