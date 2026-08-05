package starfish

import (
	"context"
	"fmt"
	"sync"
	"time"
)

// Client is the main Starfish protocol client.
type Client struct {
	mu   sync.RWMutex
	opts ClientOptions

	state       ConnectionState
	clientID    string
	project     string
	resumeToken string

	conn       *connection
	idg        *idGenerator
	bus        *eventBus
	hb         *heartbeat
	session    *sessionManager
	topics     *topicManager
	messaging  *messagingManager
	presence   *presenceManager
	stateStore *stateManager
	clock      *clockManager
	scheduled  *scheduledDelivery
	rtc        *rtcManager
	pool       *Pool

	// Media is the realtime media-plane API (spec §18, RFC 0001). It is nil when
	// RTC is not enabled, mirroring PeerConnection's nil behavior.
	Media *Media

	stateHandlers []func(ConnectionState)
	cancelReconn  context.CancelFunc
}

// NewClient creates a new Starfish client with the given options.
func NewClient(opts ClientOptions) *Client {
	idg := &idGenerator{}
	bus := newEventBus()
	conn := newConnection(idg, bus)

	c := &Client{
		opts:  opts,
		state: Disconnected,
		idg:   idg,
		bus:   bus,
		conn:  conn,
	}

	c.hb = newHeartbeat(conn, idg)
	c.session = newSessionManager(conn, idg)
	if opts.RTC != nil {
		c.rtc = newRTCManager(conn, idg, c.session.currentSession, *opts.RTC)
	}
	c.topics = newTopicManager(conn, idg, c.session.currentSession, c.rtc)
	if c.rtc != nil {
		c.Media = newMedia(c.rtc, c.session.currentSession, c.ClientID, conn, idg, c.topics)
	}
	c.messaging = newMessagingManager(conn, idg, c.session.currentSession, c.rtc)
	c.presence = newPresenceManager(conn, idg, c.session.currentSession)
	c.stateStore = newStateManager(conn, idg, c.session.currentSession)
	c.clock = newClockManager(conn, idg)
	c.scheduled = newScheduledDelivery(c.clock, bus.dispatch)
	conn.onFrame = c.scheduled.handle
	c.pool = newPool(conn, idg)

	// Register internal frame handlers
	bus.on(EventFilter{Resource: "session"}, c.session.handleFrame)
	bus.on(EventFilter{Resource: "presence"}, c.presence.handleFrame)
	bus.on(EventFilter{Resource: "topic"}, c.topics.handleFrame)
	bus.on(EventFilter{Resource: "pool"}, c.pool.handleFrame)
	bus.on(EventFilter{Resource: "state", Method: "changed"}, c.stateStore.handleChanged)

	if c.rtc != nil {
		c.rtc.onFrame = c.dispatchRTCFrame
		bus.on(EventFilter{Resource: "rtc"}, c.rtc.handleSignal)
	}

	if c.Media != nil {
		// media.map arrives over the control data channel; topic/peers over the
		// WebSocket. Both feed the media plane's routing.
		bus.on(EventFilter{Resource: "media", Method: "map"}, c.Media.handleFrame)
		bus.on(EventFilter{Resource: "topic", Method: "peers"}, c.Media.handleFrame)
	}

	return c
}

// dispatchRTCFrame handles a frame delivered over a data channel. It enforces
// receiver-side topic authorization (spec §17) before fanning the frame into
// the normal event dispatch path.
func (c *Client) dispatchRTCFrame(f *Frame) {
	if f.Header.Resource == "topic" && f.Header.Method == "message" && !c.topics.isSubscribed(f.Header.Topic) {
		return // drop unauthorized RTC topic message
	}
	c.scheduled.handle(f)
}

// Connect establishes a WebSocket connection and performs the handshake.
func (c *Client) Connect(ctx context.Context) error {
	c.setState(Connecting)

	if err := c.conn.dial(ctx, c.opts.Server); err != nil {
		c.setState(Disconnected)
		return err
	}

	// Start read loop before handshake so we can receive the welcome
	c.conn.startReadLoop(ctx)

	// Send hello
	var helloFrame *Frame
	if c.resumeToken != "" {
		helloFrame = newResumeFrame(c.idg, c.resumeToken)
	} else {
		helloFrame = newHelloFrame(c.idg, &c.opts)
	}
	c.addCapabilities(helloFrame)

	reply, err := c.conn.sendAndWait(ctx, helloFrame, 10*time.Second)
	if err != nil {
		c.conn.close()
		c.setState(Disconnected)
		return fmt.Errorf("starfish: handshake failed: %w", err)
	}

	welcome, sfErr := parseWelcome(reply)
	if sfErr != nil {
		c.conn.close()
		c.setState(Disconnected)
		return sfErr
	}

	c.mu.Lock()
	c.clientID = welcome.ClientID
	c.project = welcome.Project
	c.resumeToken = welcome.ResumeToken
	c.mu.Unlock()

	if c.rtc != nil {
		c.rtc.setICEServers(welcome.ICEServers)
	}

	// Set initial clock offset from welcome
	if welcome.ServerTime > 0 {
		c.clock.setInitialOffset(welcome.ServerTime)
	}

	// Start heartbeat
	c.hb.start(ctx, welcome.HeartbeatInterval)
	c.clock.resume()

	c.setState(Connected)

	// Set up reconnection on disconnect
	c.setupReconnection(ctx)

	return nil
}

// Disconnect gracefully closes the connection.
func (c *Client) Disconnect() {
	c.mu.Lock()
	if c.cancelReconn != nil {
		c.cancelReconn()
		c.cancelReconn = nil
	}
	c.mu.Unlock()

	c.hb.stop()
	c.clock.pause()
	c.scheduled.clear()
	if c.rtc != nil {
		c.rtc.closeAll()
	}
	c.conn.close()
	c.presence.clear()
	c.pool.clear()
	c.setState(Disconnected)
}

// addCapabilities advertises the client's capabilities in a hello frame.
func (c *Client) addCapabilities(hello *Frame) {
	if hello.Payload == nil {
		hello.Payload = map[string]any{}
	}
	hello.Payload["capabilities"] = map[string]any{"rtc": c.rtc != nil}
}

// Join joins a session.
func (c *Client) Join(ctx context.Context, session string, opts *JoinOptions) (*JoinResult, error) {
	result, err := c.session.join(ctx, session, opts)
	if err != nil {
		return nil, err
	}
	// Presence sync-on-join (§6.5): seed peer presence from the join response so
	// PresenceAll reflects where everyone already is without waiting for the next
	// presence.updated event.
	c.presence.seed(result.Clients, c.ClientID())
	return result, nil
}

// Leave leaves the current session.
func (c *Client) Leave(ctx context.Context) error {
	return c.session.leave(ctx)
}

// Pool returns the matchmaking client (§7.3). Use it to enter pools (ad-hoc or
// policy-based), run interactive claim/assign flows, and observe matches.
func (c *Client) Pool() *Pool {
	return c.pool
}

// JoinProject joins a Project and lands in a session in one call (§7.12): it
// connects (declaring project) if needed, enters the named-or-default policy,
// waits for the match, and joins the minted session. For interactive policies,
// use Pool().EnterPolicy plus the explicit claim/assign flow instead.
func (c *Client) JoinProject(ctx context.Context, project string, opts *JoinProjectOptions) (*JoinResult, error) {
	return joinProject(ctx, c, project, opts)
}

// Subscribe subscribes to a topic in the current session.
func (c *Client) Subscribe(ctx context.Context, topic string) error {
	return c.topics.subscribe(ctx, topic)
}

// Unsubscribe unsubscribes from a topic.
func (c *Client) Unsubscribe(ctx context.Context, topic string) error {
	return c.topics.unsubscribe(ctx, topic)
}

// Publish publishes a message to a topic.
func (c *Client) Publish(ctx context.Context, topic string, payload map[string]any, opts *PublishOptions) error {
	return c.topics.publish(ctx, topic, payload, opts)
}

// Send delivers a direct message to a peer.
func (c *Client) Send(ctx context.Context, to string, payload map[string]any, opts *SendOptions) error {
	return c.messaging.send(ctx, to, payload, opts)
}

// SendMulti delivers a direct message to multiple peers.
func (c *Client) SendMulti(ctx context.Context, to []string, payload map[string]any, opts *SendOptions) error {
	return c.messaging.sendMulti(ctx, to, payload, opts)
}

// Broadcast sends a message to all peers in the session.
func (c *Client) Broadcast(ctx context.Context, payload map[string]any, opts *SendOptions) error {
	return c.messaging.broadcast(ctx, payload, opts)
}

// SetPresence updates the client's presence data.
func (c *Client) SetPresence(ctx context.Context, payload map[string]any) error {
	return c.presence.set(ctx, payload)
}

// Set writes a value to the shared state store.
func (c *Client) Set(ctx context.Context, opts *SetOptions) (*StateResult, error) {
	return c.stateStore.set(ctx, opts)
}

// Get reads a value from the shared state store.
func (c *Client) Get(ctx context.Context, opts *GetOptions) (*StateResult, error) {
	return c.stateStore.get(ctx, opts)
}

// SubscribeState registers a per-key/prefix subscription for session-scoped state
// changes (§12.4). It is additive: repeated calls union with the existing set. At
// least one key or prefix must be present, else it returns ErrInvalidSubscription.
// Once any subscription is active, OnStateChanged handlers fire only for matching
// keys; with no subscription they receive every change (the firehose).
// Subscriptions are per-connection and are re-established automatically on
// reconnect.
func (c *Client) SubscribeState(ctx context.Context, opts *StateSubscribeOptions) error {
	return c.stateStore.subscribe(ctx, opts)
}

// UnsubscribeState removes specific keys and/or prefixes from the state
// subscription set (§12.4). Passing nil or an empty value clears all state
// subscriptions for the connection. Idempotent.
func (c *Client) UnsubscribeState(ctx context.Context, opts *StateSubscribeOptions) error {
	return c.stateStore.unsubscribe(ctx, opts)
}

// ClockSync synchronizes the clock with the server.
func (c *Client) ClockSync(ctx context.Context) error {
	return c.clock.sync(ctx, defaultClockSamples)
}

// ClockNow returns the estimated server time in unix milliseconds.
func (c *Client) ClockNow() int64 {
	return c.clock.now()
}

// ClockOffset returns the estimated clock offset in milliseconds.
func (c *Client) ClockOffset() int64 {
	return c.clock.getOffset()
}

// ClockError returns the estimated clock uncertainty in milliseconds. It is
// positive infinity until a full clock synchronization round succeeds.
func (c *Client) ClockError() float64 {
	return c.clock.getError()
}

// On registers an event handler with an optional filter. Returns an unsubscribe function.
func (c *Client) On(filter EventFilter, handler Handler) Unsubscribe {
	return c.bus.on(filter, handler)
}

// OnMessage registers a handler for incoming direct messages.
func (c *Client) OnMessage(handler Handler) Unsubscribe {
	return c.bus.on(EventFilter{Resource: "message", Method: "message"}, handler)
}

// OnPresence registers a handler for presence updates.
func (c *Client) OnPresence(handler Handler) Unsubscribe {
	return c.bus.on(EventFilter{Resource: "presence", Method: "updated"}, handler)
}

// OnStateChanged registers a handler for state change notifications. Delivery
// respects the active state subscription set (§12.4): with a subscription, the
// handler fires only for matching keys/prefixes; with none, it receives every
// session-scoped change.
func (c *Client) OnStateChanged(handler Handler) Unsubscribe {
	return c.stateStore.onChanged(handler)
}

// OnConnectionChange registers a handler for connection state changes.
func (c *Client) OnConnectionChange(handler func(ConnectionState)) Unsubscribe {
	c.mu.Lock()
	c.stateHandlers = append(c.stateHandlers, handler)
	idx := len(c.stateHandlers) - 1
	c.mu.Unlock()

	return func() {
		c.mu.Lock()
		if idx < len(c.stateHandlers) {
			c.stateHandlers[idx] = nil
		}
		c.mu.Unlock()
	}
}

// ClientID returns the server-assigned client ID.
func (c *Client) ClientID() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.clientID
}

// Project returns the effective Project assigned by the server (§3.5), or ""
// before the handshake completes.
func (c *Client) Project() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.project
}

// State returns the current connection state.
func (c *Client) State() ConnectionState {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.state
}

// Clients returns all clients in the current session (including self).
func (c *Client) Clients() []ClientInfo {
	return c.session.getClients()
}

// Peers returns all clients in the current session except self.
func (c *Client) Peers() []ClientInfo {
	clientID := c.ClientID()
	clients := c.session.getClients()
	peers := make([]ClientInfo, 0, len(clients))
	for _, ci := range clients {
		if ci.ID != clientID {
			peers = append(peers, ci)
		}
	}
	return peers
}

// Presence returns the presence data for a given client.
func (c *Client) Presence(clientID string) map[string]any {
	return c.presence.get(clientID)
}

// PresenceAll returns all presence data.
func (c *Client) PresenceAll() map[string]map[string]any {
	return c.presence.getAll()
}

// ConnectRTC establishes a WebRTC connection to a peer. When no channels are
// given, the standard control/stream/state channels are created.
func (c *Client) ConnectRTC(peerID string, channels ...string) error {
	if c.rtc == nil {
		return ErrRTCNotEnabled
	}
	return c.rtc.connect(peerID, channels)
}

// DisconnectRTC tears down the WebRTC connection to a peer.
func (c *Client) DisconnectRTC(peerID string) error {
	if c.rtc == nil {
		return ErrRTCNotEnabled
	}
	c.rtc.disconnect(peerID)
	return nil
}

// RTCSend delivers a payload directly to a peer over the given data-channel
// label (e.g. RTCControlChannel).
func (c *Client) RTCSend(peerID, channel string, payload map[string]any) error {
	if c.rtc == nil {
		return ErrRTCNotEnabled
	}
	return c.rtc.send(peerID, channel, payload)
}

// RTCPeers returns a snapshot of all WebRTC peer connections.
func (c *Client) RTCPeers() []RTCPeerInfo {
	if c.rtc == nil {
		return nil
	}
	return c.rtc.rtcPeers()
}

// IsRTCPeerConnected reports whether a peer has an established RTC connection.
func (c *Client) IsRTCPeerConnected(peerID string) bool {
	if c.rtc == nil {
		return false
	}
	return c.rtc.isPeerConnected(peerID)
}

// ConnectedRTCPeers returns the IDs of all connected RTC peers.
func (c *Client) ConnectedRTCPeers() []string {
	if c.rtc == nil {
		return nil
	}
	return c.rtc.getConnectedPeerIDs()
}

// OnRTCPeersChange registers a handler invoked whenever the RTC peer set or a
// peer's state changes. Returns an unsubscribe function (a no-op if RTC is
// disabled).
func (c *Client) OnRTCPeersChange(handler func([]RTCPeerInfo)) Unsubscribe {
	if c.rtc == nil {
		return func() {}
	}
	return c.rtc.onPeersChange(handler)
}

func (c *Client) setState(s ConnectionState) {
	c.mu.Lock()
	c.state = s
	handlers := make([]func(ConnectionState), len(c.stateHandlers))
	copy(handlers, c.stateHandlers)
	c.mu.Unlock()

	for _, h := range handlers {
		if h != nil {
			h(s)
		}
	}
}

func (c *Client) setupReconnection(parentCtx context.Context) {
	reconnOpts := DefaultReconnectOptions()
	if c.opts.Reconnect != nil {
		reconnOpts = *c.opts.Reconnect
	}
	if !reconnOpts.Enabled {
		return
	}

	ctx, cancel := context.WithCancel(parentCtx)
	c.mu.Lock()
	c.cancelReconn = cancel
	c.mu.Unlock()

	// Monitor connection by subscribing to the read loop ending
	go func() {
		// Wait for context cancellation (which happens when conn.close is called)
		<-ctx.Done()

		c.mu.RLock()
		state := c.state
		c.mu.RUnlock()

		// Only reconnect if we didn't intentionally disconnect
		if state == Disconnected {
			return
		}

		c.reconnectLoop(reconnOpts)
	}()
}

func (c *Client) reconnectLoop(opts ReconnectOptions) {
	c.setState(Reconnecting)
	c.clock.pause()

	// RTC peer connections are always invalidated on disconnect and must be
	// re-established after reconnection, even on successful resume (spec §3.3).
	if c.rtc != nil {
		c.rtc.closeAll()
	}

	for attempt := 0; ; attempt++ {
		delay := computeReconnectDelay(attempt, opts)
		if delay == 0 {
			c.setState(Disconnected)
			return
		}

		time.Sleep(delay)

		ctx := context.Background()
		if err := c.conn.dial(ctx, c.opts.Server); err != nil {
			continue
		}

		c.conn.startReadLoop(ctx)

		// Try resume
		var helloFrame *Frame
		c.mu.RLock()
		token := c.resumeToken
		c.mu.RUnlock()
		if token != "" {
			helloFrame = newResumeFrame(c.idg, token)
		} else {
			helloFrame = newHelloFrame(c.idg, &c.opts)
		}
		c.addCapabilities(helloFrame)

		reply, err := c.conn.sendAndWait(ctx, helloFrame, 10*time.Second)
		if err != nil {
			c.conn.close()
			continue
		}

		welcome, sfErr := parseWelcome(reply)
		if sfErr != nil {
			c.conn.close()
			continue
		}

		c.mu.Lock()
		c.clientID = welcome.ClientID
		c.project = welcome.Project
		c.resumeToken = welcome.ResumeToken
		c.mu.Unlock()

		if c.rtc != nil {
			c.rtc.setICEServers(welcome.ICEServers)
		}

		if welcome.ServerTime > 0 {
			c.clock.setInitialOffset(welcome.ServerTime)
		}

		c.hb.start(ctx, welcome.HeartbeatInterval)
		c.clock.resume()
		c.setState(Connected)

		// State subscriptions are per-connection (§12.4) and must be re-established
		// after a reconnect/resume. Best-effort: a failure does not abort recovery.
		c.stateStore.resubscribe(ctx)

		c.setupReconnection(ctx)
		return
	}
}
