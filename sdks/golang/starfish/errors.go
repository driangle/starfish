package starfish

import (
	"encoding/json"
	"fmt"
)

// Project control-plane error codes surfaced on StarfishError.Code (§20.2).
// Compare against StarfishError.Code to branch on them. These are the
// Project/policy codes introduced by the control-plane model; the full set of
// data-plane error codes is documented in the protocol spec.
const (
	// ErrProjectForbidden is returned when the requested Project is not granted
	// by the connection's credential (a credential that binds to a different
	// Project, §3.4.6).
	ErrProjectForbidden = "project.forbidden"
	// ErrProjectNotFound is returned when a referenced Project does not exist
	// where one is required.
	ErrProjectNotFound = "project.not_found"
	// ErrProjectLockdown is returned when ad-hoc create: true is attempted in a
	// locked-down Project (§3.5.2).
	ErrProjectLockdown = "project.lockdown"
	// ErrPoolPolicyNotFound is returned when a referenced matchmaking policy is
	// not declared on the Project (§7.3).
	ErrPoolPolicyNotFound = "pool.policy_not_found"
	// ErrPoolPolicyRequired is returned when no policy is named and the Project
	// declares no default policy (§7.3).
	ErrPoolPolicyRequired = "pool.policy_required"
)

// StarfishError is a structured protocol error returned in response payloads.
type StarfishError struct {
	Code     string          `json:"code"`
	Resource string          `json:"resource,omitempty"`
	Message  string          `json:"message"`
	Retry    bool            `json:"retry"`
	Details  json.RawMessage `json:"details,omitempty"`
}

func (e *StarfishError) Error() string {
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

// RequestError wraps a StarfishError with the frame ID that triggered it.
type RequestError struct {
	RequestID string
	Err       *StarfishError
}

func (e *RequestError) Error() string {
	return fmt.Sprintf("request %s failed: %s", e.RequestID, e.Err.Error())
}

func (e *RequestError) Unwrap() error {
	return e.Err
}

// ParseErrorPayload extracts a StarfishError from a response payload, if present.
func ParseErrorPayload(payload map[string]any) *StarfishError {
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

	var sfErr StarfishError
	if err := json.Unmarshal(data, &sfErr); err != nil {
		return nil
	}
	return &sfErr
}
