package starfish

import (
	"encoding/json"
	"fmt"
)

// ErrorCode identifies a structured protocol error. It is surfaced on Error.Code
// and matches the wire codes a server sends (§20.2).
type ErrorCode string

// Project control-plane error codes. Prefer matching the sentinel errors below
// with errors.Is; inspect Error.Code directly only when you need the raw code.
const (
	// CodeProjectForbidden is sent when the requested Project is not granted by
	// the connection's credential (a credential that binds to a different
	// Project, §3.4.6).
	CodeProjectForbidden ErrorCode = "project.forbidden"
	// CodeProjectNotFound is sent when a referenced Project does not exist where
	// one is required.
	CodeProjectNotFound ErrorCode = "project.not_found"
	// CodeProjectLockdown is sent when ad-hoc create: true is attempted in a
	// locked-down Project (§3.5.2).
	CodeProjectLockdown ErrorCode = "project.lockdown"
	// CodePoolPolicyNotFound is sent when a referenced matchmaking policy is not
	// declared on the Project (§7.3).
	CodePoolPolicyNotFound ErrorCode = "pool.policy_not_found"
	// CodePoolPolicyRequired is sent when no policy is named and the Project
	// declares no default policy (§7.3).
	CodePoolPolicyRequired ErrorCode = "pool.policy_required"
	// CodeStateInvalidSubscription is sent when a state.subscribe request names
	// neither keys nor prefixes, or carries an invalid key/prefix (§12.4).
	CodeStateInvalidSubscription ErrorCode = "state.invalid_subscription"
)

// Error is a structured protocol error returned in response payloads.
type Error struct {
	Code     ErrorCode       `json:"code"`
	Resource string          `json:"resource,omitempty"`
	Message  string          `json:"message"`
	Retry    bool            `json:"retry"`
	Details  json.RawMessage `json:"details,omitempty"`
}

func (e *Error) Error() string {
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

// Is reports whether target is an *Error carrying the same Code. This lets
// callers match the package's sentinel errors with errors.Is, e.g.
// errors.Is(err, starfish.ErrProjectForbidden), while the concrete cause still
// carries the full Message/Resource/Retry detail.
func (e *Error) Is(target error) bool {
	t, ok := target.(*Error)
	return ok && t.Code == e.Code
}

// Sentinel errors for the Project control-plane codes. Match them with
// errors.Is against any error returned by the SDK; the wrapped concrete *Error
// carries the server-supplied message and retry hint.
var (
	ErrProjectForbidden   error = &Error{Code: CodeProjectForbidden}
	ErrProjectNotFound    error = &Error{Code: CodeProjectNotFound}
	ErrProjectLockdown    error = &Error{Code: CodeProjectLockdown}
	ErrPoolPolicyNotFound error = &Error{Code: CodePoolPolicyNotFound}
	ErrPoolPolicyRequired error = &Error{Code: CodePoolPolicyRequired}
	// ErrInvalidSubscription is returned locally when SubscribeState is called with
	// neither keys nor prefixes (§12.4). It carries the same code the server would
	// send, so errors.Is matches either the local or the wire error.
	ErrInvalidSubscription error = &Error{Code: CodeStateInvalidSubscription}
)

// RequestError wraps an Error with the frame ID that triggered it.
type RequestError struct {
	RequestID string
	Err       *Error
}

func (e *RequestError) Error() string {
	return fmt.Sprintf("request %s failed: %s", e.RequestID, e.Err.Error())
}

func (e *RequestError) Unwrap() error {
	return e.Err
}

// parseErrorPayload extracts the concrete *Error from a response payload, or nil
// if the payload does not represent an error.
func parseErrorPayload(payload map[string]any) *Error {
	if payload == nil {
		return nil
	}

	status, _ := payload["status"].(string)
	if status != "error" {
		return nil
	}

	errObj, ok := payload["error"]
	if !ok {
		return nil
	}

	// Re-marshal and unmarshal to parse the error object.
	data, err := json.Marshal(errObj)
	if err != nil {
		return nil
	}

	var sfErr Error
	if err := json.Unmarshal(data, &sfErr); err != nil {
		return nil
	}
	return &sfErr
}
