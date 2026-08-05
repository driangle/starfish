package starfish

import "log"

// HandlerFunc processes a frame from a client.
type HandlerFunc func(c *Client, f *Frame)

// Handler dispatches incoming frames to the appropriate handler function.
type Handler struct {
	hub      *Server
	handlers map[string]HandlerFunc
}

// NewHandler creates a Handler with all message type handlers registered.
func NewHandler(hub *Server) *Handler {
	h := &Handler{
		hub:      hub,
		handlers: make(map[string]HandlerFunc),
	}

	// Connection
	h.handlers["client.hello"] = h.handleClientHello

	// Sessions
	h.handlers["session.join"] = h.requireAuth(h.handleSessionJoin)
	h.handlers["session.leave"] = h.requireAuth(h.handleSessionLeave)

	// Topics
	h.handlers["topic.subscribe"] = h.requireAuth(h.handleTopicSubscribe)
	h.handlers["topic.unsubscribe"] = h.requireAuth(h.handleTopicUnsubscribe)
	h.handlers["topic.publish"] = h.requireAuth(h.handleTopicPublish)
	h.handlers["topic.register"] = h.requireAuth(h.handleTopicRegister)
	h.handlers["topic.unregister"] = h.requireAuth(h.handleTopicUnregister)

	// Messaging
	h.handlers["message.send"] = h.requireAuth(h.handleClientSend)
	h.handlers["session.broadcast"] = h.requireAuth(h.handleSessionBroadcast)

	// Presence
	h.handlers["presence.set"] = h.requireAuth(h.handlePresenceSet)

	// State
	h.handlers["state.set"] = h.requireAuth(h.handleStateSet)
	h.handlers["state.get"] = h.requireAuth(h.handleStateGet)
	h.handlers["state.subscribe"] = h.requireAuth(h.handleStateSubscribe)
	h.handlers["state.unsubscribe"] = h.requireAuth(h.handleStateUnsubscribe)

	// System
	h.handlers["heartbeat.ping"] = h.handlePing
	h.handlers["clock.sync"] = h.handleClockSync
	h.handlers["ack.ack"] = h.requireAuth(h.handleAck)
	h.handlers["ack.nack"] = h.requireAuth(h.handleNack)

	// Pools
	h.handlers["pool.enter"] = h.requireAuth(h.handlePoolEnter)
	h.handlers["pool.leave"] = h.requireAuth(h.handlePoolLeave)
	h.handlers["pool.claim"] = h.requireAuth(h.handlePoolClaim)
	h.handlers["pool.accept"] = h.requireAuth(h.handlePoolAccept)
	h.handlers["pool.reject"] = h.requireAuth(h.handlePoolReject)
	h.handlers["pool.assign"] = h.requireAuth(h.handlePoolAssign)

	// RTC signaling
	h.handlers["rtc.connect"] = h.requireAuth(h.handleRTCConnect)
	h.handlers["rtc.offer"] = h.requireAuth(h.handleRTCOffer)
	h.handlers["rtc.answer"] = h.requireAuth(h.handleRTCAnswer)
	h.handlers["rtc.ice"] = h.requireAuth(h.handleRTCIce)
	h.handlers["rtc.connected"] = h.requireAuth(h.handleRTCConnected)
	h.handlers["rtc.disconnected"] = h.requireAuth(h.handleRTCDisconnected)

	return h
}

// Dispatch routes a frame to the appropriate handler.
func (h *Handler) Dispatch(c *Client, f *Frame) {
	key := f.Header.Resource + "." + f.Header.Method
	handler, ok := h.handlers[key]
	if !ok {
		log.Printf("unknown resource.method: %s from client %s", key, c.id)
		c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, f.Header.Resource, f.Header.Method, ErrProtocolInvalidFrame, nil))
		return
	}
	handler(c, f)
}

// requireAuth wraps a handler to ensure the client has completed the handshake.
func (h *Handler) requireAuth(fn HandlerFunc) HandlerFunc {
	return func(c *Client, f *Frame) {
		if !c.authenticated {
			c.SendFrame(NewErrorFrame(h.hub.idGen, f.Header.ID, f.Header.Resource, f.Header.Method, ErrAuthRequired, nil))
			return
		}
		fn(c, f)
	}
}
