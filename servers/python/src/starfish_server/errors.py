from __future__ import annotations

from typing import Any

from .id import IDGenerator
from .types import StarfishFrame

ERR_AUTH_REQUIRED = "auth.required"
ERR_AUTH_FAILED = "auth.failed"
ERR_PROJECT_FORBIDDEN = "project.forbidden"
ERR_PROJECT_NOT_FOUND = "project.not_found"
ERR_PROJECT_LOCKDOWN = "project.lockdown"
ERR_SESSION_NOT_FOUND = "session.not_found"
ERR_CLIENT_NOT_FOUND = "client.not_found"
ERR_TOPIC_INVALID = "topic.invalid"
ERR_TOPIC_NOT_SUBSCRIBED = "topic.not_subscribed"
ERR_TRANSPORT_UNAVAILABLE = "transport.unavailable"
ERR_RTC_FAILED = "rtc.failed"
ERR_STATE_INVALID_OP = "state.invalid_op"
ERR_STATE_CONFLICT = "state.conflict"
ERR_STATE_INVALID_SUBSCRIPTION = "state.invalid_subscription"
ERR_PAYLOAD_TOO_LARGE = "payload.too_large"
ERR_PROTOCOL_INVALID_FRAME = "protocol.invalid_frame"
ERR_PROTOCOL_UNSUPPORTED_VERSION = "protocol.unsupported_version"
ERR_POOL_NOT_FOUND = "pool.not_found"
ERR_POOL_NOT_MEMBER = "pool.not_member"
ERR_POOL_TARGET_NOT_FOUND = "pool.target_not_found"
ERR_POOL_MODE_MISMATCH = "pool.mode_mismatch"
ERR_POOL_ROLE_REQUIRED = "pool.role_required"
ERR_POOL_INVALID_GROUP = "pool.invalid_group"
ERR_POOL_POLICY_NOT_FOUND = "pool.policy_not_found"
ERR_POOL_POLICY_REQUIRED = "pool.policy_required"
ERR_INTERNAL_ERROR = "internal_error"

ERROR_MESSAGES: dict[str, str] = {
    ERR_AUTH_REQUIRED: "Authentication required.",
    ERR_AUTH_FAILED: "Authentication failed.",
    ERR_PROJECT_FORBIDDEN: "Requested Project not granted.",
    ERR_PROJECT_NOT_FOUND: "Referenced Project not found.",
    ERR_PROJECT_LOCKDOWN: "Ad-hoc creation is not permitted in a locked-down Project.",
    ERR_SESSION_NOT_FOUND: "Session does not exist.",
    ERR_CLIENT_NOT_FOUND: "Target client not found.",
    ERR_TOPIC_INVALID: "Invalid topic name.",
    ERR_TOPIC_NOT_SUBSCRIBED: "Client not subscribed to topic.",
    ERR_TRANSPORT_UNAVAILABLE: "Requested transport not available.",
    ERR_RTC_FAILED: "RTC connection failed.",
    ERR_STATE_INVALID_OP: "Invalid state operation.",
    ERR_STATE_CONFLICT: "Version mismatch.",
    ERR_STATE_INVALID_SUBSCRIPTION: "A subscription must name at least one key or prefix.",
    ERR_PAYLOAD_TOO_LARGE: "Payload exceeds size limit.",
    ERR_PROTOCOL_INVALID_FRAME: "Malformed frame.",
    ERR_PROTOCOL_UNSUPPORTED_VERSION: "None of the requested versions are supported.",
    ERR_POOL_NOT_FOUND: "Pool does not exist.",
    ERR_POOL_NOT_MEMBER: "Client is not a member of this pool.",
    ERR_POOL_TARGET_NOT_FOUND: "Target client not found in pool.",
    ERR_POOL_MODE_MISMATCH: "Operation not allowed in this pool mode.",
    ERR_POOL_ROLE_REQUIRED: "Operation requires matchmaker role.",
    ERR_POOL_INVALID_GROUP: "Group size does not match pool groupSize.",
    ERR_POOL_POLICY_NOT_FOUND: "Referenced matchmaking policy is not declared on the Project.",
    ERR_POOL_POLICY_REQUIRED: "No policy named and the Project declares no default policy.",
    ERR_INTERNAL_ERROR: "Server internal error.",
}

ERROR_RESOURCES: dict[str, str] = {
    ERR_AUTH_REQUIRED: "client",
    ERR_AUTH_FAILED: "client",
    ERR_PROJECT_FORBIDDEN: "client",
    ERR_PROJECT_NOT_FOUND: "client",
    ERR_PROJECT_LOCKDOWN: "client",
    ERR_SESSION_NOT_FOUND: "session",
    ERR_CLIENT_NOT_FOUND: "message",
    ERR_TOPIC_INVALID: "topic",
    ERR_TOPIC_NOT_SUBSCRIBED: "topic",
    ERR_TRANSPORT_UNAVAILABLE: "rtc",
    ERR_RTC_FAILED: "rtc",
    ERR_STATE_INVALID_OP: "state",
    ERR_STATE_CONFLICT: "state",
    ERR_STATE_INVALID_SUBSCRIPTION: "state",
    ERR_PAYLOAD_TOO_LARGE: "client",
    ERR_PROTOCOL_INVALID_FRAME: "client",
    ERR_PROTOCOL_UNSUPPORTED_VERSION: "client",
    ERR_POOL_NOT_FOUND: "pool",
    ERR_POOL_NOT_MEMBER: "pool",
    ERR_POOL_TARGET_NOT_FOUND: "pool",
    ERR_POOL_MODE_MISMATCH: "pool",
    ERR_POOL_ROLE_REQUIRED: "pool",
    ERR_POOL_INVALID_GROUP: "pool",
    ERR_POOL_POLICY_NOT_FOUND: "pool",
    ERR_POOL_POLICY_REQUIRED: "pool",
    ERR_INTERNAL_ERROR: "client",
}

RETRYABLE_CODES: set[str] = {
    ERR_TRANSPORT_UNAVAILABLE,
    ERR_RTC_FAILED,
    ERR_STATE_CONFLICT,
    ERR_INTERNAL_ERROR,
}


def create_error_frame(
    gen: IDGenerator,
    reply_to: str,
    code: str,
    resource: str | None = None,
    method: str | None = None,
    details: Any = None,
) -> StarfishFrame:
    error_resource = ERROR_RESOURCES.get(code, "client")
    payload: dict[str, Any] = {
        "status": "error",
        "error": {
            "code": code,
            "resource": error_resource,
            "message": ERROR_MESSAGES.get(code, "Unknown error."),
            "retry": code in RETRYABLE_CODES,
        },
    }
    if details is not None:
        payload["details"] = details

    return {
        "header": {
            "id": gen.message_id(),
            "resource": resource or error_resource,
            "method": method or "error",
            "kind": "response",
            "replyTo": reply_to,
        },
        "payload": payload,
    }
