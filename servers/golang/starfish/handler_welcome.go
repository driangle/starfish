package starfish

import "encoding/json"

// sendWelcome attaches ICE server config (if any) and sends a client.welcome
// response addressed to the given request id.
func (h *Handler) sendWelcome(c *Client, replyTo string, ts int64, wp map[string]any) {
	if len(h.hub.config.ICEServers) > 0 {
		wp["rtc"] = map[string]any{
			"iceServers": h.hub.config.ICEServers,
		}
	}
	// This server caches retained (last-value) messages (§8.4) but advertises no
	// message history (§8.5).
	wp["topics"] = map[string]any{"retain": true, "history": nil}

	// Advertise whether authentication is required (§3.4.2). Clients treat a
	// missing auth object as { required: false }.
	wp["auth"] = map[string]any{"required": authRequired(h.hub.config.Authenticator)}

	c.SendFrame(&Frame{
		Header: Header{
			ID:       h.hub.idGen.MessageID(),
			Resource: "client",
			Method:   "welcome",
			Kind:     "response",
			V:        1,
			Ts:       &ts,
			ReplyTo:  replyTo,
		},
		Payload: wp,
	})
}

// versionSupported checks if the client's version list includes v1.
// If no versions are provided, we accept (backwards compat during transition).
func versionSupported(versions []int) bool {
	if len(versions) == 0 {
		return true
	}
	for _, v := range versions {
		if v == 1 {
			return true
		}
	}
	return false
}

// marshalRaw converts a map to json.RawMessage for storage.
func marshalRaw(v any) []byte {
	data, _ := json.Marshal(v)
	return data
}
