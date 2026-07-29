package starfish

// Publisher-interest registration (§17.2): a client declares send-intent for a
// topic without subscribing, so the server delivers topic/peers to it while
// keeping it out of the subscriber list.

// handleTopicRegister records the client as a publisher for a topic (§17.2) and
// immediately delivers the current subscriber map so it can start sending
// without subscribing.
func (h *Handler) handleTopicRegister(c *Client, f *Frame) {
	if f.Header.Session == "" || f.Header.Topic == "" {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "topic", "register", ErrProtocolInvalidFrame, nil))
		return
	}

	if len(f.Header.Topic) > MaxTopicNameLen {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "topic", "register", ErrTopicInvalid, nil))
		return
	}

	if !h.requireSession(c, f) {
		return
	}

	sess := h.hub.GetSessionFor(c, f.Header.Session)
	sess.Register(f.Header.Topic, c)

	// Track on the client so leave/disconnect can clean up.
	c.mu.Lock()
	if c.publishers[f.Header.Session] == nil {
		c.publishers[f.Header.Session] = make(map[string]bool)
	}
	c.publishers[f.Header.Session][f.Header.Topic] = true
	c.mu.Unlock()

	// Deliver the current subscriber map to all recipients (now including c).
	h.sendTopicPeers(sess, f.Header.Session, f.Header.Topic, sess.GetTopicSubscriberIDs(f.Header.Topic))
}

// handleTopicUnregister withdraws the client's publisher interest for a topic.
func (h *Handler) handleTopicUnregister(c *Client, f *Frame) {
	if f.Header.Session == "" || f.Header.Topic == "" {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "topic", "unregister", ErrProtocolInvalidFrame, nil))
		return
	}

	if !h.requireSession(c, f) {
		return
	}

	sess := h.hub.GetSessionFor(c, f.Header.Session)
	sess.Unregister(f.Header.Topic, c.id)

	c.mu.Lock()
	if pubSet, ok := c.publishers[f.Header.Session]; ok {
		delete(pubSet, f.Header.Topic)
	}
	c.mu.Unlock()
}
