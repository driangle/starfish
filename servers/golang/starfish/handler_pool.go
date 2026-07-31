package starfish

type poolEnterPayload struct {
	Policy     string         `json:"policy"`
	Pool       string         `json:"pool"`
	Create     bool           `json:"create"`
	Mode       string         `json:"mode"`
	GroupSize  int            `json:"groupSize"`
	Role       string         `json:"role"`
	Attributes map[string]any `json:"attributes"`
	Filter     map[string]any `json:"filter"`
}

type poolLeavePayload struct {
	Pool string `json:"pool"`
}

type poolClaimPayload struct {
	Pool   string `json:"pool"`
	Target string `json:"target"`
}

type poolAcceptPayload struct {
	Pool string `json:"pool"`
	From string `json:"from"`
}

type poolRejectPayload struct {
	Pool string `json:"pool"`
	From string `json:"from"`
}

type poolAssignPayload struct {
	Pool   string     `json:"pool"`
	Groups [][]string `json:"groups"`
}

// Pool entry (handlePoolEnter and its policy/ad-hoc/admit helpers) lives in
// handler_pool_enter.go.

func (h *Handler) handlePoolLeave(c *Client, f *Frame) {
	payload, err := payloadAs[poolLeavePayload](f)
	if err != nil || f.Payload == nil {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "pool", "leave", ErrProtocolInvalidFrame, nil))
		return
	}

	if payload.Pool == "" {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "pool", "leave", ErrProtocolInvalidFrame, nil))
		return
	}

	pool := h.hub.GetPool(payload.Pool, c.project)
	if pool == nil {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "pool", "leave", ErrPoolNotFound, nil))
		return
	}

	if !pool.HasMember(c.id) {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "pool", "leave", ErrPoolNotMember, nil))
		return
	}

	empty := pool.RemoveMember(c.id)

	c.mu.Lock()
	delete(c.pools, payload.Pool)
	c.mu.Unlock()

	h.broadcastMemberLeft(pool, c.id, "left")

	if empty {
		h.hub.RemovePool(payload.Pool, c.project)
	}
}
