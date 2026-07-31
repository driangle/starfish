package starfish

func (h *Handler) handlePoolEnter(c *Client, f *Frame) {
	// A missing payload is valid: it is a default-policy entry with no
	// attributes (§7.3). Only a malformed payload is rejected here.
	payload, err := payloadAs[poolEnterPayload](f)
	if err != nil {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "pool", "enter", ErrProtocolInvalidFrame, nil))
		return
	}

	// Two forms (§7.3): policy-based (a declared policy owns the config) and
	// ad-hoc (the client names the pool and supplies its config). Naming a pool
	// selects the ad-hoc form; anything else is policy-based.
	if payload.Pool == "" {
		h.enterByPolicy(c, f, payload)
		return
	}
	h.enterAdHoc(c, f, payload)
}

// enterByPolicy handles policy-based entry (§7.3, §7.12): reference a declared
// policy by name, or omit it for the Project's default. The policy owns
// mode/groupSize/filter.
func (h *Handler) enterByPolicy(c *Client, f *Frame, payload poolEnterPayload) {
	// Policies are only meaningful in declared Projects; an implicit Project has
	// none, so any policy reference resolves to "not found" / "required".
	c.mu.Lock()
	config := c.projectConfig
	c.mu.Unlock()

	var policy *MatchmakingPolicy
	if config != nil {
		if payload.Policy != "" {
			policy = FindPolicy(config, payload.Policy)
		} else {
			policy = DefaultPolicy(config)
		}
	}

	if policy == nil {
		code := ErrPoolPolicyRequired
		if payload.Policy != "" {
			code = ErrPoolPolicyNotFound
		}
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "pool", "enter", code, nil))
		return
	}

	pool := h.hub.GetOrCreatePool(policy.Name, policy.Mode, policy.GroupSize, c.project)
	h.admitPoolMember(c, f, pool, payload.Role, payload.Attributes, policy.Filter)
}

// enterAdHoc handles ad-hoc entry (§7.3): the client names the pool and supplies
// its own config. Rejected in a lockdown Project, where only declared policies
// may be used.
func (h *Handler) enterAdHoc(c *Client, f *Frame, payload poolEnterPayload) {
	c.mu.Lock()
	lockdown := c.projectConfig != nil && c.projectConfig.Lockdown
	c.mu.Unlock()
	if lockdown {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "pool", "enter", ErrProjectLockdown, nil))
		return
	}

	mode := PoolModeAuto
	if payload.Mode != "" {
		switch PoolMode(payload.Mode) {
		case PoolModeAuto, PoolModeClaim, PoolModeMutual, PoolModePropose, PoolModeDelegated:
			mode = PoolMode(payload.Mode)
		default:
			c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "pool", "enter", ErrProtocolInvalidFrame, nil))
			return
		}
	}

	groupSize := payload.GroupSize
	if groupSize < 2 {
		groupSize = 2
	}

	role := payload.Role
	if role == "" {
		role = "member"
	}
	if role == "matchmaker" && mode != PoolModeDelegated {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "pool", "enter", ErrPoolModeMismatch, nil))
		return
	}

	pool := h.hub.GetPool(payload.Pool, c.project)
	if pool == nil {
		if !payload.Create {
			c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "pool", "enter", ErrPoolNotFound, nil))
			return
		}
		pool = h.hub.GetOrCreatePool(payload.Pool, mode, groupSize, c.project)
	}

	h.admitPoolMember(c, f, pool, role, payload.Attributes, payload.Filter)
}

// admitPoolMember is the shared tail for both entry forms: register the member,
// reply, announce, and run an auto-match if the pool is in auto mode.
func (h *Handler) admitPoolMember(c *Client, f *Frame, pool *Pool, role string, attributes, filter map[string]any) {
	if role == "" {
		role = "member"
	}

	members := pool.AddMember(c, attributes, filter, role)

	c.mu.Lock()
	c.pools[pool.name] = true
	c.mu.Unlock()

	resp := map[string]any{
		"status":    "ok",
		"pool":      pool.name,
		"mode":      string(pool.mode),
		"groupSize": pool.groupSize,
	}
	if pool.IsClaimBased() {
		resp["members"] = members
	}

	c.SendFrame(&Frame{
		Header: Header{
			ID:       h.hub.idGen.MessageID(),
			Resource: "pool",
			Method:   "enter",
			Kind:     "response",
			ReplyTo:  f.Header.ID,
		},
		Payload: resp,
	})

	pool.BroadcastVisible(&Frame{
		Header: Header{
			ID:       h.hub.idGen.MessageID(),
			Resource: "pool",
			Method:   "member-joined",
			Kind:     "event",
		},
		Payload: map[string]any{
			"pool": pool.name,
			"member": PoolMemberInfo{
				ID:         c.id,
				Attributes: attributes,
			},
		},
	}, c.id)

	if pool.mode == PoolModeAuto {
		h.processAutoMatches(pool)
	}
}
