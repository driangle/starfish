package bridge

import (
	"context"

	"github.com/driangle/starfish/sdks/golang/starfish"
)

// CommonConfig is the connection-level configuration drawn from the common
// flags. It is protocol-agnostic — every connector shares it.
type CommonConfig struct {
	Server        string
	Session       string
	Topic         string
	CreateSession bool
	Reliability   string // reliable | unreliable | latest
	Transport     string // ws | rtc | auto
}

// CommonConfigFrom reads the common flag values into a CommonConfig.
func CommonConfigFrom(f Flags) CommonConfig {
	return CommonConfig{
		Server:        f.String(FlagServer),
		Session:       f.String(FlagSession),
		Topic:         f.String(FlagTopic),
		CreateSession: f.Bool(FlagCreateSession),
		Reliability:   f.String(FlagReliability),
		Transport:     f.String(FlagTransport),
	}
}

// Bridge is the shared starfish connection every connector runs on. It exposes
// a publish helper for the in path and a subscribe helper for the out path, so
// connectors never touch the SDK client directly.
type Bridge struct {
	client *starfish.Client
	topic  string
	pub    *starfish.PublishOptions
	unsub  starfish.Unsubscribe
}

// Connect creates the client, performs the handshake, and joins the session.
func Connect(ctx context.Context, cfg CommonConfig) (*Bridge, error) {
	client := starfish.NewClient(starfish.ClientOptions{
		Server: cfg.Server,
		Client: &starfish.ClientIdentity{Name: "starfish-bridge", Role: "bridge"},
	})
	if err := client.Connect(ctx); err != nil {
		return nil, err
	}
	if _, err := client.Join(ctx, cfg.Session, &starfish.JoinOptions{Create: cfg.CreateSession}); err != nil {
		client.Disconnect()
		return nil, err
	}

	var pub *starfish.PublishOptions
	if d := buildDelivery(cfg.Reliability, cfg.Transport); d != nil {
		pub = &starfish.PublishOptions{Delivery: d}
	}
	return &Bridge{client: client, topic: cfg.Topic, pub: pub}, nil
}

// Publish sends a payload to the bridged topic (the in path).
func (b *Bridge) Publish(ctx context.Context, payload map[string]any) error {
	return b.client.Publish(ctx, b.topic, payload, b.pub)
}

// Subscribe subscribes to the bridged topic and delivers each message frame to
// handler (the out path).
func (b *Bridge) Subscribe(ctx context.Context, handler func(*starfish.Frame)) error {
	if err := b.client.Subscribe(ctx, b.topic); err != nil {
		return err
	}
	b.unsub = b.client.On(
		starfish.EventFilter{Resource: "topic", Method: "message", Topic: b.topic},
		handler,
	)
	return nil
}

// Close tears down the subscription and disconnects.
func (b *Bridge) Close() {
	if b.unsub != nil {
		b.unsub()
	}
	b.client.Disconnect()
}

// buildDelivery maps the reliability/transport flags to delivery options,
// returning nil when both are at their server defaults so frames stay clean.
func buildDelivery(reliability, transport string) *starfish.DeliveryOptions {
	d := &starfish.DeliveryOptions{}
	empty := true
	if reliability != "" && reliability != "reliable" {
		d.Reliability = reliability
		empty = false
	}
	if transport != "" && transport != "auto" {
		d.PreferTransport = transport
		empty = false
	}
	if empty {
		return nil
	}
	return d
}
