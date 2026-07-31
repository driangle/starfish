package starfish

import "fmt"

// validateIdentifier rejects empty identifiers with a labeled error, matching the
// TS SDK's requireIdentifier guard.
func validateIdentifier(value, label string) error {
	if value == "" {
		return fmt.Errorf("starfish: %s must be a non-empty string", label)
	}
	return nil
}

// buildAdHocEnter builds the payload for the ad-hoc (legacy) pool/enter form: the
// client names the pool and supplies its config (§7.3). Only set fields are
// included. optimisticPool is the pool name to route events to before the
// response arrives.
func buildAdHocEnter(poolName string, opts *PoolEnterOptions) (payload map[string]any, optimisticPool string, err error) {
	if err := validateIdentifier(poolName, "Pool name"); err != nil {
		return nil, "", err
	}
	if opts == nil || opts.GroupSize < 2 {
		return nil, "", fmt.Errorf("starfish: groupSize must be an integer of at least 2")
	}

	payload = map[string]any{"pool": poolName, "groupSize": opts.GroupSize}
	if opts.Mode != "" {
		payload["mode"] = string(opts.Mode)
	}
	if opts.Role != "" {
		payload["role"] = string(opts.Role)
	}
	if opts.Attributes != nil {
		payload["attributes"] = opts.Attributes
	}
	if opts.Filter != nil {
		payload["filter"] = opts.Filter
	}
	if opts.Create {
		payload["create"] = true
	}
	return payload, poolName, nil
}

// buildPolicyEnter builds the payload for the policy-based pool/enter form:
// reference a declared policy by name, or omit it for the Project's default
// policy. The policy owns mode/groupSize/filter, so the client cannot set them
// (§26.4). A named policy is its pool's name; a default-policy entry has no name
// yet, so optimisticPool is empty until the response resolves it.
func buildPolicyEnter(opts *PoolPolicyEnterOptions) (payload map[string]any, optimisticPool string, err error) {
	payload = map[string]any{}
	if opts == nil {
		return payload, "", nil
	}
	if opts.Policy != "" {
		payload["policy"] = opts.Policy
	}
	if opts.Role != "" {
		payload["role"] = string(opts.Role)
	}
	if opts.Attributes != nil {
		payload["attributes"] = opts.Attributes
	}
	return payload, opts.Policy, nil
}
