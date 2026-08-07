import type { StarfishFrame } from "./types.js";
import type { IDGenerator } from "./id.js";

export const ERR_AUTH_REQUIRED = "auth.required";
export const ERR_AUTH_FAILED = "auth.failed";
export const ERR_PROJECT_FORBIDDEN = "project.forbidden";
export const ERR_PROJECT_NOT_FOUND = "project.not_found";
export const ERR_PROJECT_LOCKDOWN = "project.lockdown";
export const ERR_SESSION_NOT_FOUND = "session.not_found";
export const ERR_SESSION_AMBIGUOUS_INSTANCE = "session.ambiguous_instance";
export const ERR_CLIENT_NOT_FOUND = "client.not_found";
export const ERR_TOPIC_INVALID = "topic.invalid";
export const ERR_TOPIC_NOT_SUBSCRIBED = "topic.not_subscribed";
export const ERR_TRANSPORT_UNAVAILABLE = "transport.unavailable";
export const ERR_RTC_FAILED = "rtc.failed";
export const ERR_STATE_INVALID_OP = "state.invalid_op";
export const ERR_STATE_CONFLICT = "state.conflict";
export const ERR_STATE_INVALID_SUBSCRIPTION = "state.invalid_subscription";
export const ERR_PAYLOAD_TOO_LARGE = "payload.too_large";
export const ERR_PROTOCOL_INVALID_FRAME = "protocol.invalid_frame";
export const ERR_PROTOCOL_UNSUPPORTED_VERSION = "protocol.unsupported_version";
export const ERR_POOL_NOT_FOUND = "pool.not_found";
export const ERR_POOL_NOT_MEMBER = "pool.not_member";
export const ERR_POOL_TARGET_NOT_FOUND = "pool.target_not_found";
export const ERR_POOL_MODE_MISMATCH = "pool.mode_mismatch";
export const ERR_POOL_ROLE_REQUIRED = "pool.role_required";
export const ERR_POOL_INVALID_GROUP = "pool.invalid_group";
export const ERR_POOL_POLICY_NOT_FOUND = "pool.policy_not_found";
export const ERR_POOL_POLICY_REQUIRED = "pool.policy_required";
export const ERR_INTERNAL_ERROR = "internal_error";

const errorMessages: Record<string, string> = {
  [ERR_AUTH_REQUIRED]: "Authentication required.",
  [ERR_AUTH_FAILED]: "Authentication failed.",
  [ERR_PROJECT_FORBIDDEN]: "Requested Project not granted.",
  [ERR_PROJECT_NOT_FOUND]: "Referenced Project not found.",
  [ERR_PROJECT_LOCKDOWN]: "Ad-hoc creation is not permitted in a locked-down Project.",
  [ERR_SESSION_NOT_FOUND]: "Session does not exist.",
  [ERR_SESSION_AMBIGUOUS_INSTANCE]:
    "Session name already joined with another instance on this connection.",
  [ERR_CLIENT_NOT_FOUND]: "Target client not found.",
  [ERR_TOPIC_INVALID]: "Invalid topic name.",
  [ERR_TOPIC_NOT_SUBSCRIBED]: "Client not subscribed to topic.",
  [ERR_TRANSPORT_UNAVAILABLE]: "Requested transport not available.",
  [ERR_RTC_FAILED]: "RTC connection failed.",
  [ERR_STATE_INVALID_OP]: "Invalid state operation.",
  [ERR_STATE_CONFLICT]: "Version mismatch.",
  [ERR_STATE_INVALID_SUBSCRIPTION]: "Subscribe request names neither keys nor prefixes.",
  [ERR_PAYLOAD_TOO_LARGE]: "Payload exceeds size limit.",
  [ERR_PROTOCOL_INVALID_FRAME]: "Malformed frame.",
  [ERR_PROTOCOL_UNSUPPORTED_VERSION]: "None of the requested versions are supported.",
  [ERR_POOL_NOT_FOUND]: "Pool does not exist.",
  [ERR_POOL_NOT_MEMBER]: "Client is not a member of this pool.",
  [ERR_POOL_TARGET_NOT_FOUND]: "Target client not found in pool.",
  [ERR_POOL_MODE_MISMATCH]: "Operation not allowed in this pool mode.",
  [ERR_POOL_ROLE_REQUIRED]: "Operation requires matchmaker role.",
  [ERR_POOL_INVALID_GROUP]: "Group size does not match pool groupSize.",
  [ERR_POOL_POLICY_NOT_FOUND]: "Referenced matchmaking policy is not declared on the Project.",
  [ERR_POOL_POLICY_REQUIRED]: "No policy named and the Project declares no default policy.",
  [ERR_INTERNAL_ERROR]: "Server internal error.",
};

const errorResources: Record<string, string> = {
  [ERR_AUTH_REQUIRED]: "client",
  [ERR_AUTH_FAILED]: "client",
  [ERR_PROJECT_FORBIDDEN]: "client",
  [ERR_PROJECT_NOT_FOUND]: "client",
  [ERR_PROJECT_LOCKDOWN]: "client",
  [ERR_SESSION_NOT_FOUND]: "session",
  [ERR_SESSION_AMBIGUOUS_INSTANCE]: "session",
  [ERR_CLIENT_NOT_FOUND]: "message",
  [ERR_TOPIC_INVALID]: "topic",
  [ERR_TOPIC_NOT_SUBSCRIBED]: "topic",
  [ERR_TRANSPORT_UNAVAILABLE]: "rtc",
  [ERR_RTC_FAILED]: "rtc",
  [ERR_STATE_INVALID_OP]: "state",
  [ERR_STATE_CONFLICT]: "state",
  [ERR_STATE_INVALID_SUBSCRIPTION]: "state",
  [ERR_PAYLOAD_TOO_LARGE]: "client",
  [ERR_PROTOCOL_INVALID_FRAME]: "client",
  [ERR_PROTOCOL_UNSUPPORTED_VERSION]: "client",
  [ERR_POOL_NOT_FOUND]: "pool",
  [ERR_POOL_NOT_MEMBER]: "pool",
  [ERR_POOL_TARGET_NOT_FOUND]: "pool",
  [ERR_POOL_MODE_MISMATCH]: "pool",
  [ERR_POOL_ROLE_REQUIRED]: "pool",
  [ERR_POOL_INVALID_GROUP]: "pool",
  [ERR_POOL_POLICY_NOT_FOUND]: "pool",
  [ERR_POOL_POLICY_REQUIRED]: "pool",
  [ERR_INTERNAL_ERROR]: "client",
};

const retryableCodes = new Set([
  ERR_TRANSPORT_UNAVAILABLE,
  ERR_RTC_FAILED,
  ERR_STATE_CONFLICT,
  ERR_INTERNAL_ERROR,
]);

export function createErrorFrame(
  gen: IDGenerator,
  replyTo: string,
  code: string,
  resource?: string,
  method?: string,
  details?: unknown,
): StarfishFrame {
  const errorResource = errorResources[code] ?? "client";
  return {
    header: {
      id: gen.messageId(),
      resource: resource ?? errorResource,
      method: method ?? "error",
      kind: "response",
      replyTo,
    },
    payload: {
      status: "error",
      error: {
        code,
        resource: errorResource,
        message: errorMessages[code] ?? "Unknown error.",
        retry: retryableCodes.has(code),
      },
      ...(details !== undefined ? { details } : {}),
    },
  };
}
