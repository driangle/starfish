package starfish

import "time"

type helloPayload struct {
	Versions  []int  `json:"versions"`
	Namespace string `json:"namespace"`
	Client    *struct {
		Name string         `json:"name"`
		Role string         `json:"role"`
		Meta map[string]any `json:"meta"`
	} `json:"client"`
	Capabilities *struct {
		RTC bool `json:"rtc"`
	} `json:"capabilities"`
	Auth        map[string]any `json:"auth"`
	ResumeToken string         `json:"resumeToken"`
}

func (h *Handler) handleClientHello(c *Client, f *Frame) {
	payload, err := payloadAs[helloPayload](f)
	if err != nil {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "client", "welcome", ErrProtocolInvalidFrame, nil))
		return
	}

	// Version negotiation: check that client supports v2
	if !versionSupported(payload.Versions) {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "client", "welcome", ErrProtocolUnsupportedVer, nil))
		return
	}

	now := time.Now()
	ts := now.UnixMilli()

	// Try resume
	if payload.ResumeToken != "" {
		entry := h.hub.resumes.Restore(payload.ResumeToken)
		if entry != nil {
			// Successful resume
			c.mu.Lock()
			c.id = entry.clientID
			c.name = entry.name
			c.role = entry.role
			c.meta = entry.meta
			c.namespace = entry.namespace
			c.rtcCapable = entry.rtcCapable
			c.sessions = entry.sessions
			c.topics = entry.topics
			c.presence = entry.presence
			c.pools = make(map[string]bool)
			for poolName := range entry.pools {
				c.pools[poolName] = true
			}
			c.authenticated = true
			c.lastActivity = now
			c.mu.Unlock()

			h.hub.RegisterClient(c)

			// Re-add client to pools
			for poolName, poolEntry := range entry.pools {
				pool := h.hub.GetPool(poolName, c.namespace)
				if pool != nil {
					pool.RestoreMember(c, poolEntry.Attributes, poolEntry.Filter, poolEntry.Role)
				}
			}

			// Re-add client to sessions
			sessionNames := make([]string, 0, len(c.sessions))
			for sessName, instance := range c.sessions {
				sess := h.hub.GetSession(sessName, c.namespace, instance)
				if sess != nil {
					sess.AddClient(c)
					// Re-subscribe to topics
					if topicSet, ok := c.topics[sessName]; ok {
						for topicName := range topicSet {
							sess.Subscribe(topicName, c)
						}
					}
				}
				sessionNames = append(sessionNames, sessName)
			}

			newToken := h.hub.idGen.ResumeToken()

			wp := map[string]any{
				"status":            "ok",
				"version":           1,
				"clientId":          c.id,
				"namespace":         c.namespace,
				"resumed":           true,
				"resumeToken":       newToken,
				"resumeTimeout":     h.hub.config.ResumeTimeout.Milliseconds(),
				"serverTime":        ts,
				"heartbeatInterval": h.hub.config.HeartbeatInterval.Milliseconds(),
				"sessions":          sessionNames,
			}

			h.sendWelcome(c, f.Header.ID, ts, wp)

			// Register new resume token
			h.hub.resumes.RegisterToken(c, newToken)
			return
		}
		// Resume failed -- fall through to fresh connection
	}

	// Reject oversized client metadata before allocating any state.
	if payload.Client != nil && payload.Client.Meta != nil {
		if len(marshalRaw(payload.Client.Meta)) > MaxClientMetaSize {
			c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "client", "welcome", ErrPayloadTooLarge, nil))
			return
		}
	}

	// Resolve the effective namespace and enforce auth policy (§3.4.6, §3.5).
	// The authenticator may honor, override, or reject the declared namespace.
	declaredNamespace := payload.Namespace
	if declaredNamespace == "" {
		declaredNamespace = DefaultNamespace
	}
	authResult := h.hub.config.Authenticator.Authenticate(AuthRequest{
		Auth:      payload.Auth,
		Namespace: declaredNamespace,
	})
	if !authResult.OK {
		code := authResult.Code
		if code == "" {
			code = ErrAuthFailed
		}
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "client", "welcome", code, nil))
		return
	}
	namespace := authResult.Namespace
	if namespace == "" {
		namespace = DefaultNamespace
	}

	// Fresh connection
	clientID := h.hub.idGen.ClientID()
	resumeToken := h.hub.idGen.ResumeToken()

	c.mu.Lock()
	c.id = clientID
	c.namespace = namespace
	if payload.Client != nil {
		c.name = payload.Client.Name
		c.role = payload.Client.Role
		if payload.Client.Meta != nil {
			c.meta = marshalRaw(payload.Client.Meta)
		}
	}
	if payload.Capabilities != nil {
		c.rtcCapable = payload.Capabilities.RTC
	}
	c.authenticated = true
	c.lastActivity = now
	c.mu.Unlock()

	h.hub.RegisterClient(c)

	wp := map[string]any{
		"status":            "ok",
		"version":           1,
		"clientId":          clientID,
		"namespace":         namespace,
		"resumeToken":       resumeToken,
		"resumeTimeout":     h.hub.config.ResumeTimeout.Milliseconds(),
		"serverTime":        ts,
		"heartbeatInterval": h.hub.config.HeartbeatInterval.Milliseconds(),
		"sessionRequired":   true,
	}

	h.sendWelcome(c, f.Header.ID, ts, wp)

	// Register resume token
	h.hub.resumes.RegisterToken(c, resumeToken)
}
