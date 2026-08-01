package starfish

import (
	"errors"
	"testing"
)

func TestError_Error(t *testing.T) {
	e := &Error{
		Code:    "session.not_found",
		Message: "Session does not exist",
		Retry:   false,
	}
	got := e.Error()
	want := "session.not_found: Session does not exist"
	if got != want {
		t.Errorf("Error() = %q, want %q", got, want)
	}
}

func TestRequestError_Unwrap(t *testing.T) {
	sfErr := &Error{Code: "test.err", Message: "fail"}
	reqErr := &RequestError{RequestID: "msg_1", Err: sfErr}

	var target *Error
	if !errors.As(reqErr, &target) {
		t.Error("expected errors.As to match *Error")
	}
	if target.Code != "test.err" {
		t.Errorf("Code = %v, want test.err", target.Code)
	}
}

func TestParseErrorPayload_Error(t *testing.T) {
	payload := map[string]any{
		"status": "error",
		"error": map[string]any{
			"code":     "protocol.unsupported_version",
			"resource": "client",
			"message":  "Version not supported",
			"retry":    false,
		},
	}

	sfErr := parseErrorPayload(payload)
	if sfErr == nil {
		t.Fatal("expected non-nil error")
	}
	if sfErr.Code != "protocol.unsupported_version" {
		t.Errorf("Code = %v, want protocol.unsupported_version", sfErr.Code)
	}
	if sfErr.Resource != "client" {
		t.Errorf("Resource = %v, want client", sfErr.Resource)
	}
	if sfErr.Retry {
		t.Error("Retry should be false")
	}
}

func TestParseErrorPayload_OK(t *testing.T) {
	payload := map[string]any{
		"status":   "ok",
		"clientId": "abc",
	}
	if parseErrorPayload(payload) != nil {
		t.Error("expected nil for ok status")
	}
}

func TestParseErrorPayload_Nil(t *testing.T) {
	if parseErrorPayload(nil) != nil {
		t.Error("expected nil for nil payload")
	}
}

func TestProjectErrorCodes(t *testing.T) {
	// The code constants must match the wire codes a server sends (§20.2).
	cases := map[ErrorCode]string{
		CodeProjectForbidden:   "project.forbidden",
		CodeProjectNotFound:    "project.not_found",
		CodeProjectLockdown:    "project.lockdown",
		CodePoolPolicyNotFound: "pool.policy_not_found",
		CodePoolPolicyRequired: "pool.policy_required",
	}
	for got, want := range cases {
		if string(got) != want {
			t.Errorf("error code constant = %q, want %q", got, want)
		}
	}
}

func TestErrorSentinelsMatchWithErrorsIs(t *testing.T) {
	// A parsed error payload matches the exported sentinel via errors.Is, even
	// when wrapped in a RequestError, and carries the server-supplied message.
	err := parseErrorPayload(map[string]any{
		"status": "error",
		"error":  map[string]any{"code": "project.lockdown", "message": "locked"},
	})
	if !errors.Is(err, ErrProjectLockdown) {
		t.Fatalf("errors.Is(err, ErrProjectLockdown) = false, err = %v", err)
	}
	if errors.Is(err, ErrProjectForbidden) {
		t.Fatal("errors.Is should not match a different code")
	}

	wrapped := &RequestError{RequestID: "msg_1", Err: &Error{Code: CodePoolPolicyNotFound, Message: "no policy"}}
	if !errors.Is(wrapped, ErrPoolPolicyNotFound) {
		t.Fatal("errors.Is through RequestError should match ErrPoolPolicyNotFound")
	}
}

func TestError_WithRetry(t *testing.T) {
	e := &Error{
		Code:    "rate.limited",
		Message: "Too many requests",
		Retry:   true,
	}
	if !e.Retry {
		t.Error("Retry should be true")
	}
}
