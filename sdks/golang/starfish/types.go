package starfish

import "time"

// ConnectionState represents the state of the client connection.
type ConnectionState string

const (
	// Disconnected means the client has no active connection, either before the
	// first Connect or after Disconnect or a terminal reconnect failure.
	Disconnected ConnectionState = "disconnected"
	// Connecting means a Connect attempt is in progress (dialing or handshaking).
	Connecting ConnectionState = "connecting"
	// Connected means the handshake completed and the client is ready for use.
	Connected ConnectionState = "connected"
	// Reconnecting means the connection dropped and automatic reconnection is
	// retrying in the background.
	Reconnecting ConnectionState = "reconnecting"
)

// Frame is the top-level protocol envelope containing a header and optional
// payload. It is a low-level wire type exposed as an escape hatch: event
// handlers registered with On/OnMessage receive the raw *Frame, and its Payload
// is an untyped map. Most callers use the higher-level methods on Client and
// only reach for Frame fields when they need protocol detail the typed API does
// not surface.
type Frame struct {
	Header  Header         `json:"header"`
	Payload map[string]any `json:"payload,omitempty"`
}

// Header contains routing and protocol metadata for a frame. Like Frame, it is a
// low-level wire type; prefer the typed Client API where one exists.
type Header struct {
	ID       string `json:"id"`
	Resource string `json:"resource"`
	Method   string `json:"method"`
	Kind     string `json:"kind"`

	V  int    `json:"v,omitempty"`
	Ts *int64 `json:"ts,omitempty"`
	// ExecAt is the synchronized server-clock time at which receivers surface
	// this frame (§22.3).
	ExecAt  *int64         `json:"execAt,omitempty"`
	Session string         `json:"session,omitempty"`
	From    string         `json:"from,omitempty"`
	To      Target         `json:"to,omitempty"`
	Topic   string         `json:"topic,omitempty"`
	ReplyTo string         `json:"replyTo,omitempty"`
	Meta    map[string]any `json:"meta,omitempty"`

	Delivery *DeliveryOptions `json:"delivery,omitempty"`
	Priority Priority         `json:"priority,omitempty"`
	// TTL discards the message if older than this many milliseconds.
	TTL *int64 `json:"ttl,omitempty"`

	// Retain, on an outbound topic/publish, asks the server to cache the message
	// as the topic's last value and replay it to future subscribers (§8.4).
	Retain bool `json:"retain,omitempty"`
	// Retained is set by the server on a delivered topic/message to mark it as a
	// replayed cached value rather than a live publish (§8.4). Live messages
	// never carry it.
	Retained bool `json:"retained,omitempty"`

	// Transport records how a frame was delivered (TransportRTC for
	// data-channel frames). It is in-memory only and never serialized onto the
	// wire.
	Transport Transport `json:"-"`
}

// Priority sets a message's scheduling priority (§5.2). The default is
// PriorityNormal.
type Priority string

const (
	PriorityLow      Priority = "low"
	PriorityNormal   Priority = "normal"
	PriorityHigh     Priority = "high"
	PriorityCritical Priority = "critical"
)

// Reliability selects a message's delivery guarantee (§5.1). The default is
// ReliabilityReliable.
type Reliability string

const (
	// ReliabilityReliable requests in-order delivery over the connection's
	// reliable lane. It is connection-scoped: frames in flight during a
	// reconnect may be lost and are not retransmitted (spec §5.3).
	ReliabilityReliable Reliability = "reliable"
	// ReliabilityUnreliable allows the message to be dropped.
	ReliabilityUnreliable Reliability = "unreliable"
	// ReliabilityLatest keeps only the newest value, dropping superseded ones.
	ReliabilityLatest Reliability = "latest"
)

// Ordering selects ordered vs. unordered delivery within a lane (§5.1). The
// default is OrderingOrdered.
type Ordering string

const (
	// OrderingOrdered preserves order within the lane.
	OrderingOrdered Ordering = "ordered"
	// OrderingUnordered allows faster, unordered delivery.
	OrderingUnordered Ordering = "unordered"
)

// DeliveryOptions controls how a message is delivered.
type DeliveryOptions struct {
	Reliability     Reliability `json:"reliability,omitempty"`
	Ordering        Ordering    `json:"ordering,omitempty"`
	PreferTransport Transport   `json:"preferTransport,omitempty"`
	Fallback        *bool       `json:"fallback,omitempty"`
	IncludeSelf     *bool       `json:"includeSelf,omitempty"`
	RequireAck      *bool       `json:"requireAck,omitempty"`
}

// ClientIdentity identifies the client during handshake.
type ClientIdentity struct {
	Name string         `json:"name,omitempty"`
	Role string         `json:"role,omitempty"`
	Meta map[string]any `json:"meta,omitempty"`
}

// AuthOptions configures authentication for the handshake. The auth envelope is
// an opaque, extensible object keyed by Type (§3.4.1): a server owns all
// validation and MAY define custom schemes, so callers can carry scheme-specific
// credential fields beyond Token via Fields.
type AuthOptions struct {
	// Type names the authentication scheme (e.g. "token", "shared-secret"). It
	// is an open set defined by the server's authenticator, so it is left as a
	// plain string. The reserved value "none" (or a nil AuthOptions) means no
	// credentials are presented.
	Type string `json:"type"`
	// Token carries the credential for the conventional "token" scheme. It is
	// omitted from the emitted envelope when empty.
	Token string `json:"token,omitempty"`
	// Fields carries additional scheme-specific credential fields for custom or
	// non-token schemes (e.g. {"secret": "..."} for "shared-secret"). Each entry
	// is merged into the auth envelope alongside type and token.
	Fields map[string]any `json:"-"`
}

// ReconnectOptions configures automatic reconnection behavior. It is client-side
// configuration and is never serialized onto the wire.
type ReconnectOptions struct {
	Enabled bool
	// MaxRetries caps the number of reconnection attempts. A negative value
	// (the default) means retry indefinitely.
	MaxRetries int
	// BaseDelay is the initial backoff before the first retry; it doubles each
	// attempt up to MaxDelay.
	BaseDelay time.Duration
	// MaxDelay caps the backoff between attempts.
	MaxDelay time.Duration
}

// DefaultReconnectOptions returns sensible reconnection defaults.
func DefaultReconnectOptions() ReconnectOptions {
	return ReconnectOptions{
		Enabled:    true,
		MaxRetries: -1, // infinite
		BaseDelay:  1 * time.Second,
		MaxDelay:   30 * time.Second,
	}
}

// ClientOptions configures a StarfishClient.
type ClientOptions struct {
	Server string

	// Project is the isolation scope for this connection (§3.5). All sessions
	// and pools resolve within it. Empty means the reserved "default" Project.
	// The effective Project assigned by the server is available via
	// Client.Project.
	//
	// A Project provisioned through the control-plane API is *declared* (it owns
	// matchmaking policies and may be locked down); one that has not is
	// *implicit* and behaves permissively (§3.5.2).
	Project string

	Client    *ClientIdentity
	Auth      *AuthOptions
	Reconnect *ReconnectOptions

	// RTC, when set, enables the WebRTC data plane and advertises the rtc
	// capability during the handshake.
	RTC *RTCOptions
}

// ClientInfo is a public representation of a connected client.
type ClientInfo struct {
	ID   string         `json:"id"`
	Name string         `json:"name,omitempty"`
	Role string         `json:"role,omitempty"`
	Meta map[string]any `json:"meta,omitempty"`
	// Presence is the peer's current presence (§11), when it has set any.
	// Populated from the join response for presence sync-on-join (§6.5). Nil for
	// a peer that has not set presence.
	Presence map[string]any `json:"presence,omitempty"`
}

// EventFilter selects which frames to receive.
type EventFilter struct {
	Resource string
	Method   string
	Topic    string
	From     string
}
