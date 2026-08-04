export interface StarfishError {
  code: string;
  resource: string;
  message: string;
  retry: boolean;
  details?: any;
}

export interface DeliveryOptions {
  reliability?: "reliable" | "unreliable" | "latest";
  ordering?: "ordered" | "unordered";
  preferTransport?: "ws" | "rtc" | "auto";
  fallback?: boolean;
  includeSelf?: boolean;
  requireAck?: boolean;
}

export interface StarfishHeader {
  id: string;
  resource: string;
  method: string;
  kind: "request" | "response" | "event";

  v?: number;
  ts?: number;
  session?: string;
  from?: string;
  to?: string | string[];
  topic?: string;
  replyTo?: string;
  meta?: Record<string, unknown>;

  delivery?: DeliveryOptions;
  priority?: "low" | "normal" | "high" | "critical";
  ttl?: number;
  // Scheduled delivery (§22.3): a server-time (ms) at which the receiver should
  // surface the frame. The server forwards immediately and preserves it.
  execAt?: number;
  // Retained (last-value) topic messages (§8.4): `retain` on an outbound
  // topic/publish, `retained` on a replayed topic/message from the server.
  retain?: boolean;
  retained?: boolean;
}

export interface StarfishFrame {
  header: StarfishHeader;
  payload?: Record<string, any>;
}
