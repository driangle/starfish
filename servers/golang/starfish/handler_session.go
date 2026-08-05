package starfish

type joinPayload struct {
	Create   bool           `json:"create"`
	Instance string         `json:"instance"`
	Name     string         `json:"name"`
	Role     string         `json:"role"`
	Meta     map[string]any `json:"meta"`
	Snapshot snapshotOpt    `json:"snapshot"`
}

func (h *Handler) handleSessionJoin(c *Client, f *Frame) {
	if f.Header.Session == "" {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "session", "join", ErrProtocolInvalidFrame, nil))
		return
	}

	payload, err := payloadAs[joinPayload](f)
	if err != nil {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "session", "join", ErrProtocolInvalidFrame, nil))
		return
	}

	name := f.Header.Session
	instance := payload.Instance
	if instance == "" {
		instance = DefaultInstance
	}

	// A connection routes subsequent frames by session name (header.session), so
	// it cannot hold two instances of the same name at once (§6.1).
	c.mu.Lock()
	existing, joined := c.sessions[name]
	project := c.project
	lockdown := c.projectConfig != nil && c.projectConfig.Lockdown
	c.mu.Unlock()
	if joined && existing != instance {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "session", "join", ErrSessionAmbiguousInst, nil))
		return
	}

	// Check if session exists
	sess := h.hub.GetSession(name, project, instance)
	if sess == nil {
		if !payload.Create {
			c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "session", "join", ErrSessionNotFound, nil))
			return
		}
		// Ad-hoc creation is forbidden in a lockdown Project (§3.5.2, §6.2); only
		// sessions minted by a declared policy may be joined.
		if lockdown {
			c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "session", "join", ErrProjectLockdown, nil))
			return
		}
		sess = h.hub.GetOrCreateSession(name, project, instance)
	}

	// Add client to session
	clients := sess.AddClient(c)

	// Presence sync-on-join (§6.5): attach each peer's current presence to its
	// client-list entry, omitting it when the peer has none.
	for i := range clients {
		if cl := sess.GetClient(clients[i].ID); cl != nil {
			if p := cl.PresenceFor(name); len(p) > 0 {
				clients[i].Presence = p
			}
		}
	}

	c.mu.Lock()
	c.sessions[name] = instance
	if payload.Name != "" {
		c.name = payload.Name
	}
	if payload.Role != "" {
		c.role = payload.Role
	}
	if payload.Meta != nil {
		c.meta = marshalRaw(payload.Meta)
	}
	c.mu.Unlock()

	// Send session join response, with the opt-in state snapshot when requested.
	respPayload := map[string]any{
		"status":   "ok",
		"clientId": c.id,
		"clients":  clients,
	}
	if snap := buildJoinSnapshot(sess, payload.Snapshot.State); snap != nil {
		respPayload["snapshot"] = snap
	}
	c.SendFrame(&Frame{
		Header: Header{
			ID:       h.hub.idGen.MessageID(),
			Resource: "session",
			Method:   "join",
			Kind:     "response",
			Session:  f.Header.Session,
			ReplyTo:  f.Header.ID,
		},
		Payload: respPayload,
	})

	// Broadcast session connected event to other clients
	sess.Broadcast(&Frame{
		Header: Header{
			ID:       h.hub.idGen.MessageID(),
			Resource: "session",
			Method:   "connected",
			Kind:     "event",
			Session:  f.Header.Session,
		},
		Payload: map[string]any{
			"client": c.Info(),
		},
	}, c.id) // Exclude the joining client
}

func (h *Handler) handleSessionLeave(c *Client, f *Frame) {
	if f.Header.Session == "" {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "session", "leave", ErrProtocolInvalidFrame, nil))
		return
	}

	c.mu.Lock()
	_, inSession := c.sessions[f.Header.Session]
	c.mu.Unlock()

	if !inSession {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "session", "leave", ErrSessionNotFound, nil))
		return
	}

	h.removeClientFromSession(c, f.Header.Session, "left")

	// Confirm to the client
	c.SendFrame(&Frame{
		Header: Header{
			ID:       h.hub.idGen.MessageID(),
			Resource: "session",
			Method:   "leave",
			Kind:     "response",
			Session:  f.Header.Session,
			ReplyTo:  f.Header.ID,
		},
		Payload: map[string]any{
			"status": "ok",
		},
	})
}

// removeClientFromSession removes a client from a session and broadcasts the disconnect.
func (h *Handler) removeClientFromSession(c *Client, sessionName string, reason string) {
	c.mu.Lock()
	instance, ok := c.sessions[sessionName]
	project := c.project
	delete(c.sessions, sessionName)
	delete(c.topics, sessionName)
	delete(c.publishers, sessionName)
	delete(c.presence, sessionName)
	c.mu.Unlock()

	if !ok {
		return
	}
	sess := h.hub.GetSession(sessionName, project, instance)
	if sess == nil {
		return
	}

	empty := sess.RemoveClient(c.id)

	// Broadcast session disconnected event
	sess.Broadcast(&Frame{
		Header: Header{
			ID:       h.hub.idGen.MessageID(),
			Resource: "session",
			Method:   "disconnected",
			Kind:     "event",
			Session:  sessionName,
		},
		Payload: map[string]any{
			"clientId": c.id,
			"reason":   reason,
		},
	}, "")

	if empty {
		h.hub.RemoveSession(sessionName, project, instance)
	}
}
