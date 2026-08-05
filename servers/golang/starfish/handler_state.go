package starfish

import (
	"encoding/json"
)

type stateSetPayload struct {
	Key             string          `json:"key"`
	Scope           string          `json:"scope"`
	Op              string          `json:"op"`
	Value           json.RawMessage `json:"value"`
	ExpectedVersion *int64          `json:"expectedVersion,omitempty"`
}

type stateGetPayload struct {
	Key   string `json:"key"`
	Scope string `json:"scope"`
}

func (h *Handler) handleStateSet(c *Client, f *Frame) {
	if f.Header.Session == "" {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "set", ErrProtocolInvalidFrame, nil))
		return
	}

	if !h.requireSession(c, f) {
		return
	}

	payload, err := payloadAs[stateSetPayload](f)
	if err != nil {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "set", ErrProtocolInvalidFrame, nil))
		return
	}

	if payload.Key == "" || (payload.Scope != "session" && payload.Scope != "self") {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "set", ErrProtocolInvalidFrame, nil))
		return
	}

	if len(payload.Value) > MaxStateValueSize {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "set", ErrPayloadTooLarge, nil))
		return
	}

	sess := h.hub.GetSessionFor(c, f.Header.Session)
	if sess == nil {
		return
	}

	entry, applyErr := sess.state.Apply(payload.Op, payload.Key, payload.Scope, c.id, payload.Value, payload.ExpectedVersion)
	if applyErr != nil {
		if conflict, ok := applyErr.(*ConflictError); ok {
			errFrame := NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "set", ErrStateConflict, nil)
			errFrame.Payload["details"] = map[string]any{
				"key":             payload.Key,
				"expectedVersion": *payload.ExpectedVersion,
				"actualVersion":   conflict.ActualVersion,
				"currentValue":    json.RawMessage(conflict.CurrentValue),
			}
			c.SendFrame(errFrame)
			return
		}
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "set", ErrStateInvalidOp, nil))
		return
	}

	// Reply with state set response
	c.SendFrame(&Frame{
		Header: Header{
			ID:       h.hub.idGen.MessageID(),
			Resource: "state",
			Method:   "set",
			Kind:     "response",
			Session:  f.Header.Session,
			ReplyTo:  f.Header.ID,
		},
		Payload: map[string]any{
			"status":  "ok",
			"key":     payload.Key,
			"scope":   payload.Scope,
			"value":   json.RawMessage(entry.Value),
			"version": entry.Version,
		},
	})

	// Broadcast state changed event for session-scoped state. self-scoped values are
	// private to the client and are never fanned out (§12.4). Delivery is filtered
	// by each connection's per-key subscription set (§12.5).
	if payload.Scope == "session" {
		sess.BroadcastStateChanged(&Frame{
			Header: Header{
				ID:       h.hub.idGen.MessageID(),
				Resource: "state",
				Method:   "changed",
				Kind:     "event",
				Session:  f.Header.Session,
			},
			Payload: map[string]any{
				"key":       payload.Key,
				"scope":     payload.Scope,
				"op":        payload.Op,
				"value":     json.RawMessage(entry.Value),
				"version":   entry.Version,
				"updatedBy": c.id,
			},
		}, payload.Key, "")
	}
}

func (h *Handler) handleStateGet(c *Client, f *Frame) {
	if f.Header.Session == "" {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "get", ErrProtocolInvalidFrame, nil))
		return
	}

	if !h.requireSession(c, f) {
		return
	}

	payload, err := payloadAs[stateGetPayload](f)
	if err != nil {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "get", ErrProtocolInvalidFrame, nil))
		return
	}

	if payload.Key == "" || (payload.Scope != "session" && payload.Scope != "self") {
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, "state", "get", ErrProtocolInvalidFrame, nil))
		return
	}

	sess := h.hub.GetSessionFor(c, f.Header.Session)
	if sess == nil {
		return
	}

	entry := sess.state.Get(payload.Key, payload.Scope, c.id)

	c.SendFrame(&Frame{
		Header: Header{
			ID:       h.hub.idGen.MessageID(),
			Resource: "state",
			Method:   "get",
			Kind:     "response",
			Session:  f.Header.Session,
			ReplyTo:  f.Header.ID,
		},
		Payload: map[string]any{
			"status":  "ok",
			"key":     payload.Key,
			"scope":   payload.Scope,
			"value":   json.RawMessage(entry.Value),
			"version": entry.Version,
		},
	})
}
