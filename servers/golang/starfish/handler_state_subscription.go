package starfish

type stateSubscribePayload struct {
	Scope    string   `json:"scope"`
	Keys     []string `json:"keys"`
	Prefixes []string `json:"prefixes"`
}

func (h *Handler) handleStateSubscribe(c *Client, f *Frame) {
	if f.Header.Session == "" {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "subscribe", ErrProtocolInvalidFrame, nil))
		return
	}

	if !h.requireSession(c, f) {
		return
	}

	payload, err := payloadAs[stateSubscribePayload](f)
	if err != nil {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "subscribe", ErrProtocolInvalidFrame, nil))
		return
	}

	// At least one key or prefix must be present (§12.4).
	if len(payload.Keys) == 0 && len(payload.Prefixes) == 0 {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "subscribe", ErrStateInvalidSub, nil))
		return
	}

	sess := h.hub.GetSessionFor(c, f.Header.Session)
	if sess == nil {
		return
	}

	sess.SubscribeState(c.id, payload.Keys, payload.Prefixes)

	c.SendFrame(&Frame{
		Header: Header{
			ID:       h.hub.idGen.MessageID(),
			Resource: "state",
			Method:   "subscribe",
			Kind:     "response",
			Session:  f.Header.Session,
			ReplyTo:  f.Header.ID,
		},
		Payload: map[string]any{
			"status": "ok",
		},
	})
}

func (h *Handler) handleStateUnsubscribe(c *Client, f *Frame) {
	if f.Header.Session == "" {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "unsubscribe", ErrProtocolInvalidFrame, nil))
		return
	}

	if !h.requireSession(c, f) {
		return
	}

	payload, err := payloadAs[stateSubscribePayload](f)
	if err != nil {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "unsubscribe", ErrProtocolInvalidFrame, nil))
		return
	}

	sess := h.hub.GetSessionFor(c, f.Header.Session)
	if sess == nil {
		return
	}

	// Omitting both keys and prefixes clears all subscriptions. Idempotent (§12.4).
	sess.UnsubscribeState(c.id, payload.Keys, payload.Prefixes)

	c.SendFrame(&Frame{
		Header: Header{
			ID:       h.hub.idGen.MessageID(),
			Resource: "state",
			Method:   "unsubscribe",
			Kind:     "response",
			Session:  f.Header.Session,
			ReplyTo:  f.Header.ID,
		},
		Payload: map[string]any{
			"status": "ok",
		},
	})
}
