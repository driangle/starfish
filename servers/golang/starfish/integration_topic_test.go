package starfish_test

import (
	"encoding/json"
	"testing"

	"github.com/driangle/starfish/servers/golang/starfish"
)

// peersSubscribers extracts the subscribers array from a topic/peers frame.
func peersSubscribers(t *testing.T, f *starfish.Frame) []string {
	t.Helper()
	raw, ok := f.Payload["subscribers"].([]any)
	if !ok {
		t.Fatalf("missing subscribers in peers payload: %v", f.Payload)
	}
	ids := make([]string, len(raw))
	for i, v := range raw {
		ids[i], _ = v.(string)
	}
	return ids
}

// TestTopicUnsubscribeNotSubscribed verifies that unsubscribing from a topic
// the client never subscribed to returns a topic.not_subscribed error.
func TestTopicUnsubscribeNotSubscribed(t *testing.T) {
	env := newTestEnv(t)

	c := env.connect(t)
	hello(t, c, "c")
	joinSession(t, c, "s1")

	sendFrame(t, c, &starfish.Frame{
		Header: starfish.Header{ID: "unsub_1", Resource: "topic", Method: "unsubscribe", Kind: "request", Session: "s1", Topic: "never-subscribed"},
	})

	got := readFrame(t, c)
	if status, _ := got.Payload["status"].(string); status != "error" {
		t.Fatalf("expected error status, got %v", got.Payload)
	}
	errObj, _ := got.Payload["error"].(map[string]any)
	if code, _ := errObj["code"].(string); code != "topic.not_subscribed" {
		t.Fatalf("expected topic.not_subscribed, got %v", got.Payload["error"])
	}
}

// TestTopicPublisherReceivesPeers verifies that a client which registers
// publisher interest (§17.2) but does not subscribe still receives the
// topic/peers map, and never appears in the subscribers list itself.
func TestTopicPublisherReceivesPeers(t *testing.T) {
	env := newTestEnv(t)

	// Publisher: registers but never subscribes.
	pub := env.connect(t)
	hello(t, pub, "pub")
	joinSession(t, pub, "s1")

	// Subscriber.
	sub := env.connect(t)
	wSub := hello(t, sub, "sub")
	subID := getClientID(t, wSub)
	joinSession(t, sub, "s1")
	_ = readFrame(t, pub) // session/connected for sub

	// Publisher registers for "stage" before anyone subscribes.
	sendFrame(t, pub, &starfish.Frame{
		Header: starfish.Header{ID: "reg_1", Resource: "topic", Method: "register", Kind: "request", Session: "s1", Topic: "stage"},
	})
	// It receives an immediate topic/peers with no subscribers yet.
	peers0 := readFrame(t, pub)
	if peers0.Header.Resource != "topic" || peers0.Header.Method != "peers" {
		t.Fatalf("expected topic/peers on register, got %s/%s", peers0.Header.Resource, peers0.Header.Method)
	}
	if subs := peersSubscribers(t, peers0); len(subs) != 0 {
		t.Fatalf("expected no subscribers yet, got %v", subs)
	}

	// Subscriber subscribes.
	sendFrame(t, sub, &starfish.Frame{
		Header: starfish.Header{ID: "sub_1", Resource: "topic", Method: "subscribe", Kind: "request", Session: "s1", Topic: "stage"},
	})
	_ = readFrame(t, sub) // subscribe response
	_ = readFrame(t, sub) // topic/peers for sub

	// The publisher — though not subscribed — receives the updated subscriber map.
	peers1 := readFrame(t, pub)
	if peers1.Header.Method != "peers" {
		t.Fatalf("expected topic/peers, got %s/%s", peers1.Header.Resource, peers1.Header.Method)
	}
	subs := peersSubscribers(t, peers1)
	if len(subs) != 1 || subs[0] != subID {
		t.Fatalf("expected subscribers [%s] (publisher excluded), got %v", subID, subs)
	}
}

// TestTopicPublisherDoesNotReceivePublish verifies that a registered-but-not-
// subscribed publisher receives the peers map but not published payloads (§17.2).
func TestTopicPublisherDoesNotReceivePublish(t *testing.T) {
	env := newTestEnv(t)

	// A pure publisher: registered on "stage" but not subscribed.
	pub := env.connect(t)
	wPub := hello(t, pub, "pub")
	pubID := getClientID(t, wPub)
	joinSession(t, pub, "s1")

	// A subscriber.
	sub := env.connect(t)
	hello(t, sub, "sub")
	joinSession(t, sub, "s1")
	_ = readFrame(t, pub) // session/connected for sub

	// The message sender.
	sender := env.connect(t)
	hello(t, sender, "sender")
	joinSession(t, sender, "s1")
	_ = readFrame(t, pub) // session/connected for sender
	_ = readFrame(t, sub) // session/connected for sender

	// Publisher registers.
	sendFrame(t, pub, &starfish.Frame{
		Header: starfish.Header{ID: "reg_1", Resource: "topic", Method: "register", Kind: "request", Session: "s1", Topic: "stage"},
	})
	_ = readFrame(t, pub) // topic/peers (empty)

	// Subscriber subscribes.
	sendFrame(t, sub, &starfish.Frame{
		Header: starfish.Header{ID: "sub_1", Resource: "topic", Method: "subscribe", Kind: "request", Session: "s1", Topic: "stage"},
	})
	_ = readFrame(t, sub) // subscribe response
	_ = readFrame(t, sub) // topic/peers for sub
	_ = readFrame(t, pub) // topic/peers update (now lists sub)

	// Sender publishes to "stage", then immediately sends a sentinel DM to the
	// publisher. Frames from one connection are processed in order, so if the
	// publisher's next frame is the sentinel, it never got the topic payload.
	sendFrame(t, sender, &starfish.Frame{
		Header:  starfish.Header{ID: "pub_1", Resource: "topic", Method: "publish", Kind: "request", Session: "s1", Topic: "stage"},
		Payload: map[string]any{"cue": "go"},
	})
	to, _ := json.Marshal(pubID)
	sendFrame(t, sender, &starfish.Frame{
		Header:  starfish.Header{ID: "dm_1", Resource: "message", Method: "send", Kind: "request", Session: "s1", To: to},
		Payload: map[string]any{"sentinel": true},
	})

	// The subscriber receives the topic message.
	msg := readFrame(t, sub)
	if msg.Header.Method != "message" || msg.Header.Topic != "stage" {
		t.Fatalf("expected topic/message on stage for subscriber, got %s/%s topic=%s", msg.Header.Resource, msg.Header.Method, msg.Header.Topic)
	}

	// The registered-but-not-subscribed publisher receives ONLY the sentinel.
	got := readFrame(t, pub)
	if got.Header.Resource != "message" || got.Header.Method != "message" {
		t.Fatalf("publisher received %s/%s; expected the sentinel DM (no topic payload)", got.Header.Resource, got.Header.Method)
	}
	if got.Payload["sentinel"] != true {
		t.Fatalf("publisher first frame was not the sentinel: %v", got.Payload)
	}
}

// TestTopicPublisherUnregister verifies that after unregistering, a publisher
// stops receiving topic/peers updates (§17.2).
func TestTopicPublisherUnregister(t *testing.T) {
	env := newTestEnv(t)

	pub := env.connect(t)
	wPub := hello(t, pub, "pub")
	pubID := getClientID(t, wPub)
	joinSession(t, pub, "s1")

	sub := env.connect(t)
	hello(t, sub, "sub")
	joinSession(t, sub, "s1")
	_ = readFrame(t, pub) // session/connected for sub

	// Register then unregister.
	sendFrame(t, pub, &starfish.Frame{
		Header: starfish.Header{ID: "reg_1", Resource: "topic", Method: "register", Kind: "request", Session: "s1", Topic: "stage"},
	})
	_ = readFrame(t, pub) // topic/peers (empty)
	sendFrame(t, pub, &starfish.Frame{
		Header: starfish.Header{ID: "unreg_1", Resource: "topic", Method: "unregister", Kind: "request", Session: "s1", Topic: "stage"},
	})

	// Subscriber subscribes; the publisher, now unregistered, must not receive a
	// peers update. Use sub itself as the sender of a sentinel DM to the pub.
	sendFrame(t, sub, &starfish.Frame{
		Header: starfish.Header{ID: "sub_1", Resource: "topic", Method: "subscribe", Kind: "request", Session: "s1", Topic: "stage"},
	})
	_ = readFrame(t, sub) // subscribe response
	_ = readFrame(t, sub) // topic/peers for sub
	to, _ := json.Marshal(pubID)
	sendFrame(t, sub, &starfish.Frame{
		Header:  starfish.Header{ID: "dm_1", Resource: "message", Method: "send", Kind: "request", Session: "s1", To: to},
		Payload: map[string]any{"sentinel": true},
	})

	got := readFrame(t, pub)
	if got.Header.Resource != "message" || got.Payload["sentinel"] != true {
		t.Fatalf("unregistered publisher received %s/%s (expected only the sentinel DM)", got.Header.Resource, got.Header.Method)
	}
}
