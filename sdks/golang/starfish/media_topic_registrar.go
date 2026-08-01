package starfish

import "context"

// topicRegistrar registers publisher interest in a media topic (spec §17.2) so
// the server delivers the topic/peers subscriber map to a publisher without it
// subscribing to — and thereby receiving — its own topic. Interest is registered
// on the first publication for a topic and withdrawn when the last one stops.
type topicRegistrar struct {
	conn    frameSender
	idg     *idGenerator
	session func() string

	// counts is the number of active publications per topic; a topic is
	// registered while its count is > 0.
	counts map[string]int
}

func newTopicRegistrar(conn frameSender, idg *idGenerator, session func() string) *topicRegistrar {
	return &topicRegistrar{
		conn:    conn,
		idg:     idg,
		session: session,
		counts:  map[string]int{},
	}
}

// add notes a new publication on topic, registering interest on the first.
func (r *topicRegistrar) add(topic string) {
	count := r.counts[topic]
	r.counts[topic] = count + 1
	if count == 0 {
		r.send("register", topic)
	}
}

// remove notes a publication on topic stopping. It returns true when the last
// one is gone (interest withdrawn), so the caller can drop cached state.
func (r *topicRegistrar) remove(topic string) bool {
	count := r.counts[topic]
	if count > 1 {
		r.counts[topic] = count - 1
		return false
	}
	delete(r.counts, topic)
	if count == 1 {
		r.send("unregister", topic)
		return true
	}
	return false
}

func (r *topicRegistrar) send(method, topic string) {
	session := r.session()
	if session == "" {
		return
	}
	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       r.idg.Next("reg"),
			Resource: "topic",
			Method:   method,
			Kind:     "request",
			Session:  session,
			Topic:    topic,
		},
	}
	// Fire-and-forget: registration is best-effort control-plane signaling.
	_ = r.conn.send(context.Background(), frame)
}
