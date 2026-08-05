package starfish

import "encoding/json"

// Error codes defined by the Starfish v0.1 specification.
const (
	ErrAuthRequired           = "auth.required"
	ErrAuthFailed             = "auth.failed"
	ErrProjectForbidden       = "project.forbidden"
	ErrProjectNotFound        = "project.not_found"
	ErrProjectLockdown        = "project.lockdown"
	ErrSessionNotFound        = "session.not_found"
	ErrSessionAmbiguousInst   = "session.ambiguous_instance"
	ErrClientNotFound         = "client.not_found"
	ErrTopicInvalid           = "topic.invalid"
	ErrTopicNotSubscribed     = "topic.not_subscribed"
	ErrTransportUnavailable   = "transport.unavailable"
	ErrRTCFailed              = "rtc.failed"
	ErrStateInvalidOp         = "state.invalid_op"
	ErrStateConflict          = "state.conflict"
	ErrStateInvalidSub        = "state.invalid_subscription"
	ErrPayloadTooLarge        = "payload.too_large"
	ErrProtocolInvalidFrame   = "protocol.invalid_frame"
	ErrProtocolUnsupportedVer = "protocol.unsupported_version"
	ErrInternalError          = "internal_error"

	// Pool errors
	ErrPoolNotFound       = "pool.not_found"
	ErrPoolNotMember      = "pool.not_member"
	ErrPoolTargetNotFound = "pool.target_not_found"
	ErrPoolModeMismatch   = "pool.mode_mismatch"
	ErrPoolRoleRequired   = "pool.role_required"
	ErrPoolInvalidGroup   = "pool.invalid_group"
	ErrPoolPolicyNotFound = "pool.policy_not_found"
	ErrPoolPolicyRequired = "pool.policy_required"
)

// errorInfo holds the message, default resource, and retry hint for each error code.
type errorInfo struct {
	Message  string
	Resource string
	Retry    bool
}

// errorRegistry maps error codes to their metadata per the v0.1 spec.
var errorRegistry = map[string]errorInfo{
	ErrAuthRequired:           {"Authentication required.", "client", false},
	ErrAuthFailed:             {"Authentication failed.", "client", false},
	ErrProjectForbidden:       {"Requested Project not granted.", "client", false},
	ErrProjectNotFound:        {"Referenced Project not found.", "client", false},
	ErrProjectLockdown:        {"Ad-hoc creation is not permitted in a locked-down Project.", "client", false},
	ErrSessionNotFound:        {"Session does not exist.", "session", false},
	ErrSessionAmbiguousInst:   {"Session name already joined with another instance on this connection.", "session", false},
	ErrClientNotFound:         {"Target client not found.", "message", false},
	ErrTopicInvalid:           {"Invalid topic name.", "topic", false},
	ErrTopicNotSubscribed:     {"Client not subscribed to topic.", "topic", false},
	ErrTransportUnavailable:   {"Requested transport not available.", "rtc", true},
	ErrRTCFailed:              {"RTC connection failed.", "rtc", true},
	ErrStateInvalidOp:         {"Invalid state operation.", "state", false},
	ErrStateConflict:          {"Version mismatch.", "state", true},
	ErrStateInvalidSub:        {"Subscribe request names neither keys nor prefixes, or an invalid key/prefix.", "state", false},
	ErrPayloadTooLarge:        {"Payload exceeds size limit.", "", false},
	ErrProtocolInvalidFrame:   {"Malformed frame.", "", false},
	ErrProtocolUnsupportedVer: {"Unsupported protocol version.", "client", false},
	ErrInternalError:          {"Server internal error.", "", true},

	// Pool errors
	ErrPoolNotFound:       {"Pool does not exist.", "pool", false},
	ErrPoolNotMember:      {"Client is not in this pool.", "pool", false},
	ErrPoolTargetNotFound: {"Claim target is not in the pool.", "pool", false},
	ErrPoolModeMismatch:   {"Operation not allowed in this pool mode.", "pool", false},
	ErrPoolRoleRequired:   {"Operation requires matchmaker role.", "pool", false},
	ErrPoolInvalidGroup:   {"Group does not match pool's group size.", "pool", false},
	ErrPoolPolicyNotFound: {"Referenced matchmaking policy is not declared on the Project.", "pool", false},
	ErrPoolPolicyRequired: {"No policy named and the Project declares no default policy.", "pool", false},
}

// NewErrorFrame creates a v0.1 error response frame.
// The resource and method identify which request this error responds to.
func NewErrorFrame(gen *IDGenerator, replyTo string, resource string, method string, code string, details any) *Frame {
	info, ok := errorRegistry[code]
	if !ok {
		info = errorInfo{Message: "Unknown error.", Resource: resource, Retry: false}
	}

	errResource := info.Resource
	if errResource == "" {
		errResource = resource
	}

	sfErr := &StarfishError{
		Code:     code,
		Resource: errResource,
		Message:  info.Message,
		Retry:    info.Retry,
	}

	if details != nil {
		if raw, err := json.Marshal(details); err == nil {
			sfErr.Details = raw
		}
	}

	payload := map[string]any{
		"status": "error",
		"error":  sfErr,
	}

	return &Frame{
		Header: Header{
			ID:       gen.MessageID(),
			Resource: resource,
			Method:   method,
			Kind:     "response",
			ReplyTo:  replyTo,
		},
		Payload: payload,
	}
}
