package starfish

import (
	"context"
	"sync"
	"time"
)

// topicManager handles topic subscribe/unsubscribe/publish and tracks the
// server-pushed subscription map used for RTC topic routing.
type topicManager struct {
	conn    *connection
	idg     *idGenerator
	session func() string
	rtc     *rtcManager

	mu            sync.RWMutex
	subscriptions map[string]bool
	topicPeers    map[string][]string
}

func newTopicManager(conn *connection, idg *idGenerator, session func() string, rtc *rtcManager) *topicManager {
	return &topicManager{
		conn:          conn,
		idg:           idg,
		session:       session,
		rtc:           rtc,
		subscriptions: make(map[string]bool),
		topicPeers:    make(map[string][]string),
	}
}

// subscribe sends a topic.subscribe request.
func (t *topicManager) subscribe(ctx context.Context, topic string) error {
	if err := ValidateTopicName(topic); err != nil {
		return err
	}

	ts := time.Now().UnixMilli()
	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       t.idg.Next("topic"),
			Resource: "topic",
			Method:   "subscribe",
			Kind:     "request",
			Session:  t.session(),
			Topic:    topic,
			Ts:       &ts,
		},
	}

	if _, err := t.conn.sendAndWait(ctx, frame, 0); err != nil {
		return err
	}

	t.mu.Lock()
	t.subscriptions[topic] = true
	t.mu.Unlock()
	return nil
}

// unsubscribe sends a topic.unsubscribe request.
func (t *topicManager) unsubscribe(ctx context.Context, topic string) error {
	ts := time.Now().UnixMilli()
	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       t.idg.Next("topic"),
			Resource: "topic",
			Method:   "unsubscribe",
			Kind:     "request",
			Session:  t.session(),
			Topic:    topic,
			Ts:       &ts,
		},
	}

	err := t.conn.send(ctx, frame)

	t.mu.Lock()
	delete(t.subscriptions, topic)
	delete(t.topicPeers, topic)
	t.mu.Unlock()
	return err
}

// PublishOptions configures a topic publish.
type PublishOptions struct {
	// Delivery selects the reliability/ordering guarantee and transport preference
	// for this publish. Nil uses the defaults (reliable, ordered).
	Delivery *DeliveryOptions
	// Priority sets the message's scheduling priority. The zero value is
	// PriorityNormal.
	Priority Priority
	// ExecAt is the synchronized server-clock time at which receivers should
	// surface the message (§22.3). Nil omits scheduled delivery.
	ExecAt *int64
	// TTL discards the message if it is not delivered within this duration. The
	// zero value means no TTL. Sub-millisecond precision is not preserved.
	TTL time.Duration
	// Retain caches this message as the topic's last value and replays it to
	// every future subscriber on subscribe (§8.4). Publish with Retain and a nil
	// payload to clear the retained value. A retained publish always rides WS so
	// the server can cache it, regardless of Delivery.PreferTransport.
	Retain bool
}

// publishTransport picks the transport for a publish. A retained publish always
// rides WS so the server can cache the value (§8.4), independent of
// preferTransport; otherwise the standard routing rules apply.
func publishTransport(frame *Frame, opts *PublishOptions, state rtcState) (transportDecision, error) {
	if opts != nil && opts.Retain {
		return transportDecision{transport: TransportWS}, nil
	}
	var delivery *DeliveryOptions
	if opts != nil {
		delivery = opts.Delivery
	}
	return selectTransport(frame, delivery, state)
}

// publish sends a topic.publish message over the selected transport.
func (t *topicManager) publish(ctx context.Context, topic string, payload map[string]any, opts *PublishOptions) error {
	if err := ValidateTopicName(topic); err != nil {
		return err
	}

	ts := time.Now().UnixMilli()
	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       t.idg.Next("topic"),
			Resource: "topic",
			Method:   "publish",
			Kind:     "request",
			Session:  t.session(),
			Topic:    topic,
			Ts:       &ts,
		},
		Payload: payload,
	}

	var delivery *DeliveryOptions
	if opts != nil {
		applyPublishOptions(&frame.Header, opts)
		delivery = opts.Delivery
	}

	state := newRTCState(t.rtc, t.getTopicPeers)
	decision, err := publishTransport(frame, opts, state)
	if err != nil {
		return err
	}
	if decision.transport == TransportRTC {
		channel := rtcChannelForDelivery(delivery)
		var firstErr error
		for _, peerID := range decision.peers {
			if err := t.rtc.sendToPeer(peerID, channel, frame); err != nil && firstErr == nil {
				firstErr = err
			}
		}
		return firstErr
	}
	return t.conn.send(ctx, frame)
}

func applyPublishOptions(header *Header, opts *PublishOptions) {
	if opts == nil {
		return
	}
	header.Delivery = opts.Delivery
	header.Priority = opts.Priority
	header.TTL = ttlMillis(opts.TTL)
	header.ExecAt = opts.ExecAt
	header.Retain = opts.Retain
}

// handleFrame records the subscription map pushed by the server (topic/peers).
func (t *topicManager) handleFrame(f *Frame) {
	if f.Header.Resource != "topic" || f.Header.Method != "peers" {
		return
	}
	subscribers := []string{}
	if raw, ok := f.Payload["subscribers"].([]any); ok {
		for _, v := range raw {
			if s, ok := v.(string); ok {
				subscribers = append(subscribers, s)
			}
		}
	}
	t.mu.Lock()
	t.topicPeers[f.Header.Topic] = subscribers
	t.mu.Unlock()
}

// isSubscribed reports whether the client is subscribed to a topic. Used for
// receiver-side validation of RTC topic messages (spec §17).
func (t *topicManager) isSubscribed(topic string) bool {
	t.mu.RLock()
	defer t.mu.RUnlock()
	return t.subscriptions[topic]
}

// getTopicPeers returns the current subscriber set for a topic.
func (t *topicManager) getTopicPeers(topic string) []string {
	t.mu.RLock()
	defer t.mu.RUnlock()
	peers := t.topicPeers[topic]
	out := make([]string, len(peers))
	copy(out, peers)
	return out
}
