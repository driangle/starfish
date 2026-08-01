import Foundation

public struct StarfishError: Error, Sendable, CustomStringConvertible {
    public let code: ErrorCode
    public let message: String
    public let resource: String?
    public let retry: Bool?
    public let details: AnyCodable?

    public init(code: ErrorCode, message: String, resource: String? = nil, retry: Bool? = nil, details: AnyCodable? = nil) {
        self.code = code
        self.message = message
        self.resource = resource
        self.retry = retry
        self.details = details
    }

    public var description: String {
        "StarfishError(\(code.rawValue)): \(message)"
    }

    /// The server-originated wire error code (spec §20.2) when this error came
    /// from a server error frame, e.g. `"project.lockdown"`; `nil` for
    /// client-side errors. Server errors surface as `code == .serverError` with
    /// the wire code carried in `details["code"]`; compare against
    /// `ServerErrorCode` for type-safe branching.
    public var serverCode: String? {
        (details?.value as? [String: Any])?["code"] as? String
    }

    public enum ErrorCode: String, Sendable, Codable {
        case connectionFailed = "CONNECTION_FAILED"
        case notConnected = "NOT_CONNECTED"
        case disconnected = "DISCONNECTED"
        case noSession = "NO_SESSION"
        case requestTimeout = "REQUEST_TIMEOUT"
        case serverError = "SERVER_ERROR"
        case payloadTooLarge = "PAYLOAD_TOO_LARGE"
        case topicNameTooLong = "TOPIC_NAME_TOO_LONG"
        case validationError = "VALIDATION_ERROR"
        case rtcNotEnabled = "RTC_NOT_ENABLED"
        case rtcNoPeer = "RTC_NO_PEER"
        case rtcChannelNotOpen = "RTC_CHANNEL_NOT_OPEN"
        case transportUnavailable = "TRANSPORT_UNAVAILABLE"
        case noWebSocket = "NO_WEBSOCKET"
        case notInPool = "NOT_IN_POOL"
        case poolModeNotAllowed = "POOL_MODE_NOT_ALLOWED"
    }
}

/// The structured error codes a Starfish server can return on the data plane
/// (spec §20.2). `StarfishError.serverCode` is a plain `String?` (the wire code
/// as-received); this enum names the known server-originated codes so consumers
/// can branch on them safely:
///
/// ```swift
/// if let error = error as? StarfishError,
///    error.serverCode == ServerErrorCode.projectLockdown.rawValue { … }
/// ```
///
/// Provisioning (control-plane) errors are HTTP status codes, not these codes,
/// and are never surfaced through `StarfishError`.
public enum ServerErrorCode: String, Sendable, CaseIterable {
    case authRequired = "auth.required"
    case authFailed = "auth.failed"
    case projectForbidden = "project.forbidden"
    case projectNotFound = "project.not_found"
    case projectLockdown = "project.lockdown"
    case sessionNotFound = "session.not_found"
    case sessionAmbiguousInstance = "session.ambiguous_instance"
    case clientNotFound = "client.not_found"
    case topicInvalid = "topic.invalid"
    case topicNotSubscribed = "topic.not_subscribed"
    case transportUnavailable = "transport.unavailable"
    case rtcFailed = "rtc.failed"
    case dataInvalidOp = "data.invalid_op"
    case dataConflict = "data.conflict"
    case poolNotFound = "pool.not_found"
    case poolNotMember = "pool.not_member"
    case poolTargetNotFound = "pool.target_not_found"
    case poolModeMismatch = "pool.mode_mismatch"
    case poolRoleRequired = "pool.role_required"
    case poolInvalidGroup = "pool.invalid_group"
    case poolPolicyNotFound = "pool.policy_not_found"
    case poolPolicyRequired = "pool.policy_required"
    case payloadTooLarge = "payload.too_large"
    case protocolInvalidFrame = "protocol.invalid_frame"
    case protocolUnsupportedVersion = "protocol.unsupported_version"
    case internalError = "internal_error"
}

/// Error shape as it appears in protocol frames.
public struct StarfishFrameError: Sendable, Codable {
    public let code: String
    public let message: String
    public let resource: String?
    public let retry: Bool?
    public let details: AnyCodable?

    public init(code: String, message: String, resource: String? = nil, retry: Bool? = nil, details: AnyCodable? = nil) {
        self.code = code
        self.message = message
        self.resource = resource
        self.retry = retry
        self.details = details
    }
}
