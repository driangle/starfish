package starfish_test

import (
	"testing"

	"github.com/driangle/starfish/servers/golang/starfish"
	"nhooyr.io/websocket"
)

// publishRetain publishes to a topic with header.retain set.
func publishRetain(t *testing.T, conn *websocket.Conn, session, topic string, payload map[string]any) {
	t.Helper()
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "pub", Resource: "topic", Method: "publish", Kind: "request", Session: session, Topic: topic, Retain: true},
		Payload: payload,
	})
}

// syncBarrier waits for a state/get response, confirming (by same-connection frame
// ordering) that prior fire-and-forget frames on this connection are processed.
func syncBarrier(t *testing.T, conn *websocket.Conn, session string) {
	t.Helper()
	sendFrame(t, conn, &starfish.Frame{
		Header:  starfish.Header{ID: "barrier", Resource: "state", Method: "get", Kind: "request", Session: session},
		Payload: map[string]any{"key": "__barrier__", "scope": "session"},
	})
	_ = readFrame(t, conn)
}

func subscribeTopic(t *testing.T, conn *websocket.Conn, session, topic string) {
	t.Helper()
	sendFrame(t, conn, &starfish.Frame{
		Header: starfish.Header{ID: "sub", Resource: "topic", Method: "subscribe", Kind: "request", Session: session, Topic: topic},
	})
}

func TestRetainedTopicDeliveredOnSubscribe(t *testing.T) {
	env := newTestEnv(t)

	pub := env.connect(t)
	pubID := getClientID(t, hello(t, pub, "pub"))
	joinSession(t, pub, "s1")
	publishRetain(t, pub, "s1", "lights", map[string]any{"cue": "blackout"})
	syncBarrier(t, pub, "s1") // ensure the retained publish is stored

	sub := env.connect(t)
	hello(t, sub, "sub")
	joinSession(t, sub, "s1")
	_ = readFrame(t, pub) // session/connected for sub

	subscribeTopic(t, sub, "s1", "lights")
	_ = readFrame(t, sub) // subscribe response

	msg := readFrame(t, sub)
	if msg.Header.Method != "message" || !msg.Header.Retained {
		t.Fatalf("expected retained topic/message, got method=%s retained=%v", msg.Header.Method, msg.Header.Retained)
	}
	if msg.Header.From != pubID {
		t.Fatalf("expected from=%s (original publisher), got %s", pubID, msg.Header.From)
	}
	if msg.Payload["cue"] != "blackout" {
		t.Fatalf("expected cue=blackout, got %v", msg.Payload)
	}
}

func TestRetainedNullPayloadClears(t *testing.T) {
	env := newTestEnv(t)

	pub := env.connect(t)
	hello(t, pub, "pub")
	joinSession(t, pub, "s1")
	publishRetain(t, pub, "s1", "lights", map[string]any{"cue": "blackout"})
	// A retain publish with a nil payload clears the cached value.
	sendFrame(t, pub, &starfish.Frame{
		Header: starfish.Header{ID: "clr", Resource: "topic", Method: "publish", Kind: "request", Session: "s1", Topic: "lights", Retain: true},
	})
	syncBarrier(t, pub, "s1")

	sub := env.connect(t)
	hello(t, sub, "sub")
	joinSession(t, sub, "s1")
	_ = readFrame(t, pub) // session/connected

	subscribeTopic(t, sub, "s1", "lights")
	_ = readFrame(t, sub) // subscribe response

	// No retained message — the next frame is topic/peers, not a message.
	next := readFrame(t, sub)
	if next.Header.Method == "message" {
		t.Fatalf("expected no retained message after clear, got %v", next.Payload)
	}
}

func TestLiveMessageNeverRetained(t *testing.T) {
	env := newTestEnv(t)

	sub := env.connect(t)
	hello(t, sub, "sub")
	joinSession(t, sub, "s1")
	subscribeTopic(t, sub, "s1", "lights")
	_ = readFrame(t, sub) // subscribe response
	_ = readFrame(t, sub) // topic/peers

	pub := env.connect(t)
	hello(t, pub, "pub")
	joinSession(t, pub, "s1")
	_ = readFrame(t, sub) // session/connected for pub

	publishRetain(t, pub, "s1", "lights", map[string]any{"cue": "go"})

	msg := readFrame(t, sub)
	if msg.Header.Method != "message" {
		t.Fatalf("expected topic/message, got %s", msg.Header.Method)
	}
	if msg.Header.Retained {
		t.Fatalf("a live retained publish must not carry header.retained on the live fan-out")
	}
}

func TestWelcomeAdvertisesRetainCapability(t *testing.T) {
	env := newTestEnv(t)
	conn := env.connect(t)
	welcome := hello(t, conn, "a")

	topics, ok := welcome.Payload["topics"].(map[string]any)
	if !ok {
		t.Fatalf("welcome missing topics capability: %v", welcome.Payload)
	}
	if topics["retain"] != true {
		t.Fatalf("expected topics.retain=true, got %v", topics["retain"])
	}
}
