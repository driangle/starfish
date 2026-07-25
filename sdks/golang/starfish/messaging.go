package starfish

import (
	"context"
	"time"
)

// SendOptions configures a direct message or broadcast.
type SendOptions struct {
	Delivery *DeliveryOptions
	Priority string
	TTL      *int64
}

// messagingManager handles direct messaging and broadcast.
type messagingManager struct {
	conn    *connection
	idg     *IDGenerator
	session func() string
	rtc     *rtcManager
}

func newMessagingManager(conn *connection, idg *IDGenerator, session func() string, rtc *rtcManager) *messagingManager {
	return &messagingManager{
		conn:    conn,
		idg:     idg,
		session: session,
		rtc:     rtc,
	}
}

// send delivers a direct message to a single peer.
func (m *messagingManager) send(ctx context.Context, to string, payload map[string]any, opts *SendOptions) error {
	frame := m.buildSend(SingleTarget(to), payload, opts)
	return m.route(ctx, frame, deliveryOf(opts))
}

// sendMulti delivers a direct message to multiple peers.
func (m *messagingManager) sendMulti(ctx context.Context, to []string, payload map[string]any, opts *SendOptions) error {
	frame := m.buildSend(MultiTarget(to...), payload, opts)
	return m.route(ctx, frame, deliveryOf(opts))
}

// broadcast sends a message to all peers in the session. Broadcast always uses
// WebSocket (no RTC mesh fan-out).
func (m *messagingManager) broadcast(ctx context.Context, payload map[string]any, opts *SendOptions) error {
	ts := time.Now().UnixMilli()
	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       m.idg.Next("broadcast"),
			Resource: "session",
			Method:   "broadcast",
			Kind:     "request",
			Session:  m.session(),
			Ts:       &ts,
		},
		Payload: payload,
	}
	if opts != nil {
		frame.Header.Delivery = opts.Delivery
		frame.Header.Priority = opts.Priority
		frame.Header.TTL = opts.TTL
	}
	return m.conn.send(ctx, frame)
}

func (m *messagingManager) buildSend(to Target, payload map[string]any, opts *SendOptions) *Frame {
	ts := time.Now().UnixMilli()
	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       m.idg.Next("send"),
			Resource: "message",
			Method:   "send",
			Kind:     "request",
			Session:  m.session(),
			To:       to,
			Ts:       &ts,
		},
		Payload: payload,
	}
	if opts != nil {
		frame.Header.Delivery = opts.Delivery
		frame.Header.Priority = opts.Priority
		frame.Header.TTL = opts.TTL
	}
	return frame
}

// route sends a frame over the transport chosen by selectTransport.
func (m *messagingManager) route(ctx context.Context, frame *Frame, delivery *DeliveryOptions) error {
	state := newRTCState(m.rtc, nil)
	decision, err := selectTransport(frame, delivery, state)
	if err != nil {
		return err
	}
	if decision.transport == TransportRTC {
		channel := rtcChannelForDelivery(delivery)
		var firstErr error
		for _, peerID := range decision.peers {
			if err := m.rtc.sendToPeer(peerID, channel, frame); err != nil && firstErr == nil {
				firstErr = err
			}
		}
		return firstErr
	}
	return m.conn.send(ctx, frame)
}

func deliveryOf(opts *SendOptions) *DeliveryOptions {
	if opts == nil {
		return nil
	}
	return opts.Delivery
}
