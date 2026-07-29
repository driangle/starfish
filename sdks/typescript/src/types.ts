import type { RTCOptions } from "./rtc-types.js";

export type * from "./media-types.js";
export type * from "./rtc-types.js";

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
  meta?: Record<string, unknown>;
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
  delivery?: DeliveryOptions;
  priority?: "low" | "normal" | "high" | "critical";
  ttl?: number;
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
   * Isolation namespace for this connection (§3.5). All sessions and pools
   * resolve within it. Omit for the `"default"` namespace. The effective
   * namespace assigned by the server is exposed on `StarfishClient.namespace`.
   */
  namespace?: string;
  client?: ClientIdentity;
  auth?: { type: string; token?: string };
  reconnect?: ReconnectOptions;
  rtc?: RTCOptions;
}

export type DataOp =
  | "replace"
  | "merge"
  | "set.add"
  | "set.remove"
  | "list.add"
  | "list.remove"
  | "counter.add"
  | "delete";

export interface SaveOptions {
  key: string;
  scope: "self" | "session";
  op: DataOp;
  data?: unknown;
  expectedVersion?: number;
}

export interface DataResult {
  key: string;
  scope: "self" | "session";
  data: unknown;
  version: number;
}

export interface JoinOptions {
  name?: string;
  role?: string;
  meta?: Record<string, unknown>;
  create?: boolean;
  /**
   * Instantiation discriminator for the session name (§6.1). Lets a stable
   * session name be reused for distinct rooms over time. Omit for the
   * `"default"` instance.
   */
  instance?: string;
}

export interface ClientInfo {
  id: string;
  name?: string;
  role?: string;
  meta?: Record<string, unknown>;
}

export interface EventFilter {
  resource?: string;
  method?: string;
  topic?: string;
  from?: string;
}

export type ConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting";
