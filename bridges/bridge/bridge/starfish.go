package bridge

import (
	"context"
	"errors"
	"fmt"

	"github.com/driangle/starfish/sdks/golang/starfish"
)

// CommonConfig is the connection-level configuration for a bridge run: the
// common flag values plus the invocation's identity context (which connector
// and direction). It is protocol-agnostic — every connector shares it.
type CommonConfig struct {
	Server        string
	Project       string // project to connect under; empty is the default project
	Session       string // fixed session to join; empty selects the policy path
	Policy        string // matchmaking policy to join; empty uses the project default
	Topic         string
	CreateSession bool
	Reliability   string // reliable | unreliable | latest
	Transport     string // ws | rtc | auto
	Label         string // operator-chosen source label (from --label)

	// Connector and Direction identify the running bridge in presence. They are
	// invocation context, not flags, so the caller sets them after CommonConfigFrom.
	Connector string
	Direction Direction
}

// CommonConfigFrom reads the common flag values into a CommonConfig. The caller
// fills in Connector and Direction, which are not flags.
func CommonConfigFrom(f Flags) CommonConfig {
	return CommonConfig{
		Server:        f.String(FlagServer),
		Project:       f.String(FlagProject),
		Session:       f.String(FlagSession),
		Policy:        f.String(FlagPolicy),
		Topic:         f.String(FlagTopic),
		CreateSession: f.Bool(FlagCreateSession),
		Reliability:   f.String(FlagReliability),
		Transport:     f.String(FlagTransport),
		Label:         f.String(FlagLabel),
	}
}

// identity builds the client identity a bridge advertises in presence. Source
// provenance lives here — on the connection — not stamped into every payload:
// subscribers resolve a frame's Header.From to this once, via the roster.
func identity(cfg CommonConfig) *starfish.ClientIdentity {
	name := "starfish-bridge"
	if cfg.Connector != "" {
		name += "/" + cfg.Connector
	}
	if cfg.Label != "" {
		name = cfg.Label // an operator-chosen label is the friendliest roster name
	}

	meta := map[string]any{}
	putIf(meta, "connector", cfg.Connector)
	putIf(meta, "direction", string(cfg.Direction))
	putIf(meta, "topic", cfg.Topic)
	putIf(meta, "label", cfg.Label)

	return &starfish.ClientIdentity{Name: name, Role: "bridge", Meta: meta}
}

// putIf sets key only when value is non-empty, keeping the meta map clean.
func putIf(m map[string]any, key, value string) {
	if value != "" {
		m[key] = value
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

// Connect creates the client, declares the project at the handshake, and lands
// the bridge in its target session (a fixed --session or a --policy join).
func Connect(ctx context.Context, cfg CommonConfig) (*Bridge, error) {
	client := starfish.NewClient(starfish.ClientOptions{
		Server:  cfg.Server,
		Project: cfg.Project,
		Client:  identity(cfg),
	})
	if err := land(ctx, client, cfg); err != nil {
		client.Disconnect(context.Background())
		return nil, describeConnectError(cfg, err)
	}

	var pub *starfish.PublishOptions
	if d := buildDelivery(cfg.Reliability, cfg.Transport); d != nil {
		pub = &starfish.PublishOptions{Delivery: d}
	}
	return &Bridge{client: client, topic: cfg.Topic, pub: pub}, nil
}

// land brings the client into its target session. The default path is a fixed
// session (a bridge typically owns a room): connect, then join. When no session
// is named, the bridge joins via a policy: JoinProject connects declaring the
// project, enters the named policy (or the project default when empty), waits
// for the match, and joins the minted session.
func land(ctx context.Context, client *starfish.Client, cfg CommonConfig) error {
	if cfg.Session == "" {
		_, err := client.JoinProject(ctx, cfg.Project, &starfish.JoinProjectOptions{Policy: cfg.Policy})
		return err
	}
	if err := client.Connect(ctx); err != nil {
		return err
	}
	_, err := client.Join(ctx, cfg.Session, &starfish.JoinOptions{Create: cfg.CreateSession})
	return err
}

// describeConnectError translates the Project control-plane sentinels into
// operator-actionable messages while preserving the wrapped cause for errors.Is.
func describeConnectError(cfg CommonConfig, err error) error {
	project := cfg.Project
	if project == "" {
		project = "default"
	}
	switch {
	case errors.Is(err, starfish.ErrProjectNotFound):
		return fmt.Errorf("project %q not found: declare it via the control plane, or connect to an implicit project: %w", project, err)
	case errors.Is(err, starfish.ErrProjectForbidden):
		return fmt.Errorf("project %q is not permitted for this connection: %w", project, err)
	case errors.Is(err, starfish.ErrProjectLockdown):
		return fmt.Errorf("project %q is locked down: --create-session is not allowed; join an existing session or use --policy: %w", project, err)
	case errors.Is(err, starfish.ErrPoolPolicyNotFound):
		return fmt.Errorf("policy %q is not declared on project %q: %w", cfg.Policy, project, err)
	case errors.Is(err, starfish.ErrPoolPolicyRequired):
		return fmt.Errorf("no --policy value given and project %q declares no default policy: %w", project, err)
	}
	return err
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
	b.client.Disconnect(context.Background())
}

// buildDelivery maps the reliability/transport flags to delivery options,
// returning nil when both are at their server defaults so frames stay clean.
func buildDelivery(reliability, transport string) *starfish.DeliveryOptions {
	d := &starfish.DeliveryOptions{}
	empty := true
	if reliability != "" && reliability != "reliable" {
		d.Reliability = starfish.Reliability(reliability)
		empty = false
	}
	if transport != "" && transport != "auto" {
		d.PreferTransport = starfish.Transport(transport)
		empty = false
	}
	if empty {
		return nil
	}
	return d
}
