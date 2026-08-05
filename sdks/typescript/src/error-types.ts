/**
 * The Starfish error model: the typed error codes and the {@link StarfishError}
 * carried across the SDK. Kept in one module so the code unions and the error
 * class stay together and `types.ts` can re-export them as part of the barrel.
 */

/**
 * The structured error codes a Starfish server can return on the data plane
 * (§20.2). These name the known server-originated codes so consumers can branch
 * on them type-safely:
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

/**
 * Error codes the SDK raises client-side (before or independent of a server
 * response) — connection lifecycle, local validation, and RTC preconditions.
 * Distinct from {@link ServerErrorCode}, which names server-originated codes.
 */
export type ClientErrorCode =
  | "ALREADY_CONNECTED"
  | "CLOCK_SYNC_FAILED"
  | "CONNECTION_FAILED"
  | "CONNECTION_LOST"
  | "CONNECTION_TIMEOUT"
  | "DISCONNECTED"
  | "MALFORMED_RESPONSE"
  | "NOT_CONNECTED"
  | "NO_RTC"
  | "NO_SESSION"
  | "NO_WEBSOCKET"
  | "PAYLOAD_TOO_LARGE"
  | "REQUEST_TIMEOUT"
  | "RTC_CHANNEL_NOT_OPEN"
  | "RTC_NOT_ENABLED"
  | "RTC_NO_PEER"
  | "TOPIC_NAME_TOO_LONG"
  | "TRANSPORT_UNAVAILABLE"
  | "VALIDATION_ERROR";

/**
 * The full set of codes {@link StarfishError.code} can carry: SDK client-side
 * codes plus server-originated codes. The `(string & {})` member preserves
 * autocomplete for the known literals while still accepting any forward-compat
 * code a newer server might send, so consumers can `switch` on the known cases
 * with a `default` fallthrough.
 */
export type StarfishErrorCode = ClientErrorCode | ServerErrorCode | (string & {});

export class StarfishError extends Error {
  constructor(
    public readonly code: StarfishErrorCode,
    message: string,
    public readonly resource?: string,
    public readonly retry?: boolean,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "StarfishError";
  }
}
