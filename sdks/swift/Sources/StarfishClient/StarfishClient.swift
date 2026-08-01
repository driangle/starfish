import Foundation

/// Main entry point for the Starfish SDK.
///
/// Composes all domain modules and provides a unified API for
/// connection management, sessions, topics, messaging, presence,
/// shared data, clock synchronization, and events.
public final class StarfishClient: @unchecked Sendable {
    private let connection: Connection
    private let heartbeat: Heartbeat
    private let _events: Events
    private let _session: Session
    private let _topics: Topics
    private let _messaging: Messaging
    private let _presence: Presence
    private let _data: DataModule
    private let _pool: Pool
    private let _rtc: RTCManager?
    private let _media: Media?

    /// Server time synchronization.
    public let clock: Clock

    public init(options: StarfishClientOptions) {
        let connection = Connection(options: options)
        let session = Session(connection: connection)
        self.connection = connection
        self.heartbeat = Heartbeat(connection: connection)
        self.clock = Clock(connection: connection)
        self._events = Events()
        self._session = session

        // Create the RTC data-plane manager when RTC is enabled, so messaging and
        // topics can route eligible frames over data channels.
        if let rtcOptions = options.rtc {
            self._rtc = RTCManager(
                idGen: connection.idGen,
                session: { session.current },
                options: rtcOptions,
                sendFrame: { try connection.send($0) }
            )
        } else {
            self._rtc = nil
        }

        let topics = Topics(connection: connection, session: session, rtc: _rtc)
        self._topics = topics
        self._messaging = Messaging(connection: connection, session: session, rtc: _rtc)
        self._presence = Presence(connection: connection, session: session)
        self._data = DataModule(connection: connection, session: session)
        self._pool = Pool(connection: connection, session: session)

        // The media plane rides on the RTC data plane, so it exists only when RTC
        // is enabled. It reuses the data-topic subscription authority (§18.3).
        if let rtc = _rtc {
            self._media = Media(
                rtc: rtc,
                session: { session.current },
                clientId: { connection.clientId },
                idGen: connection.idGen,
                sendFrame: { try connection.send($0) },
                subscribeTopic: { topic in _ = try await topics.subscribe(topic: topic) },
                unsubscribeTopic: { topic in try topics.unsubscribe(topic: topic) }
            )
        } else {
            self._media = nil
        }

        // Route frames delivered over RTC data channels back through the normal
        // dispatch path, and feed server-provided ICE config from the welcome.
        _rtc?.onFrame = { [weak self] frame in self?.dispatchFrame(frame) }
        connection.onWelcome = { [weak self] welcome in self?.handleWelcome(welcome) }

        connection.frames$.subscribe { [weak self] frame in
            self?.dispatchFrame(frame)
        }

        connection.state$.subscribe { [weak self] state in
            if state == .connected {
                self?.heartbeat.start()
            } else {
                self?.heartbeat.stop()
            }
        }
    }

    private func dispatchFrame(_ frame: StarfishFrame) {
        if frame.header.resource == "rtc" {
            _rtc?.handleSignal(frame)
            return
        }
        _events.dispatch(frame)
        _session.handleFrame(frame)
        _topics.handleFrame(frame)
        _presence.handleFrame(frame)
        _data.handleFrame(frame)
        _pool.handleFrame(frame)
        _media?.handleFrame(frame)
    }

    /// Feeds server-provided ICE servers from the welcome into the RTC manager.
    private func handleWelcome(_ welcome: StarfishFrame) {
        guard let rtc = _rtc else { return }
        rtc.setICEServers(parseICEServers(welcome.payloadValue("iceServers")))
    }

    // MARK: - Connection

    /// The current connection state as an AsyncStream.
    public var connectionState: AsyncStream<ConnectionState> {
        connection.state$.stream
    }

    /// The client ID assigned by the server after connection.
    public var clientId: String? {
        connection.clientId
    }

    /// The effective Project assigned by the server (spec §3.5), or `nil` before
    /// the handshake completes.
    public var project: String? {
        connection.project
    }

    /// Whether the client is currently connected (handshake completed).
    public var isConnected: Bool {
        connection.state$.value == .connected
    }

    /// Connect to the Starfish server, optionally declaring the Project to bind
    /// this connection to (spec §3.5.1). When `project` is omitted the option
    /// value (or the reserved `"default"` Project) is used.
    @discardableResult
    public func connect(project: String? = nil) async throws -> StarfishFrame {
        if let project { connection.setProject(project) }
        return try await connection.connect()
    }

    /// Disconnect from the server.
    public func disconnect() {
        heartbeat.stop()
        _presence.clear()
        // RTC connections are always invalidated on WebSocket disconnect.
        _rtc?.closeAll()
        connection.disconnect()
    }

    // MARK: - WebRTC (data plane)

    /// Whether the WebRTC data plane is enabled (RTC options were provided).
    public var isRTCEnabled: Bool { _rtc != nil }

    /// Establish a WebRTC connection to a peer. When no channels are given the
    /// three standard channels (control/stream/state) are created.
    public func connectRTC(peerId: String, channels: [String] = []) throws {
        guard let rtc = _rtc else { throw rtcNotEnabledError() }
        try rtc.connect(peerId: peerId, channels: channels)
    }

    /// Tear down the WebRTC connection to a peer.
    public func disconnectRTC(peerId: String) throws {
        guard let rtc = _rtc else { throw rtcNotEnabledError() }
        rtc.disconnect(peerId: peerId)
    }

    /// Deliver a payload directly to a peer over the given data-channel label
    /// (e.g. `RTCChannel.control`).
    public func rtcSend(peerId: String, channel: String, payload: [String: AnyCodable]) throws {
        guard let rtc = _rtc else { throw rtcNotEnabledError() }
        try rtc.send(peerId: peerId, channel: channel, payload: payload)
    }

    /// A snapshot of all WebRTC peer connections.
    public func rtcPeers() -> [RTCPeerInfo] {
        _rtc?.rtcPeers() ?? []
    }

    /// Whether a peer has an established RTC connection.
    public func isRTCPeerConnected(_ peerId: String) -> Bool {
        _rtc?.isPeerConnected(peerId) ?? false
    }

    /// The IDs of all connected RTC peers.
    public func connectedRTCPeers() -> [String] {
        _rtc?.getConnectedPeerIds() ?? []
    }

    /// Register a handler invoked whenever the RTC peer set or a peer's state
    /// changes. Returns an unsubscribe closure (a no-op if RTC is disabled).
    @discardableResult
    public func onRTCPeersChange(_ handler: @escaping @Sendable ([RTCPeerInfo]) -> Void) -> Unsubscribe {
        _rtc?.onPeersChange(handler) ?? {}
    }

    /// The underlying peer connection for a peer, or nil. Escape hatch for
    /// advanced use (e.g. adding media tracks) not covered by the SDK surface.
    public func peerConnection(_ peerId: String) -> PeerConnectionLike? {
        _rtc?.getPeerConnection(peerId)
    }

    // MARK: - WebRTC (media plane)

    /// The realtime media plane (spec §18, RFC 0001), or nil when RTC is not
    /// enabled. Use it to `share` local tracks and receive remote streams.
    public var media: Media? { _media }

    private func rtcNotEnabledError() -> StarfishError {
        StarfishError(code: .rtcNotEnabled, message: "RTC is not enabled; provide RTC options in StarfishClientOptions")
    }

    // MARK: - Session

    /// All clients in the current session.
    public var clients: AsyncStream<[ClientInfo]> {
        _session.clients$.stream
    }

    /// All peers (excluding self) in the current session.
    public var peers: AsyncStream<[ClientInfo]> {
        _session.peers$.stream
    }

    /// Join a session.
    @discardableResult
    public func join(session: String, options: JoinOptions? = nil) async throws -> StarfishFrame {
        try await _session.join(session: session, options: options)
    }

    /// Leave the current session.
    public func leave() throws {
        _presence.clear()
        try _session.leave()
    }

    // MARK: - Topics

    /// Subscribe to a topic.
    @discardableResult
    public func subscribe(topic: String, callback: (@Sendable (StarfishFrame) -> Void)? = nil) async throws -> StarfishFrame {
        try await _topics.subscribe(topic: topic, callback: callback)
    }

    /// Unsubscribe from a topic.
    public func unsubscribe(topic: String) throws {
        try _topics.unsubscribe(topic: topic)
    }

    /// Publish a message to a topic.
    public func publish(topic: String, payload: AnyCodable, options: HeaderOptions? = nil) throws {
        try _topics.publish(topic: topic, payload: payload, options: options)
    }

    /// Get an AsyncStream of messages for a specific topic.
    public func topicStream(_ topic: String) -> AsyncStream<StarfishFrame> {
        _topics.topic$(topic).stream
    }

    // MARK: - Messaging

    /// Send a direct message to one or more clients.
    public func send(to: FrameTarget, payload: AnyCodable, options: HeaderOptions? = nil) throws {
        try _messaging.send(to: to, payload: payload, options: options)
    }

    /// Send a direct message to a single client.
    public func send(to clientId: String, payload: AnyCodable, options: HeaderOptions? = nil) throws {
        try _messaging.send(to: .single(clientId), payload: payload, options: options)
    }

    /// Broadcast a message to all clients in the session.
    public func broadcast(payload: AnyCodable, options: HeaderOptions? = nil) throws {
        try _messaging.broadcast(payload: payload, options: options)
    }

    // MARK: - Presence

    /// Access the presence manager.
    public var presence: Presence { _presence }

    /// Presence data for all peers as an AsyncStream.
    public var presenceStream: AsyncStream<[String: AnyCodable]> {
        _presence.presence$.stream
    }

    // MARK: - Data

    /// Save shared data.
    public func save(_ options: SaveOptions) async throws -> DataResult {
        try await _data.save(options)
    }

    /// Get shared data.
    public func get(key: String, scope: DataScope) async throws -> DataResult {
        try await _data.get(key: key, scope: scope)
    }

    /// Stream of all data changes.
    public var dataChanges: AsyncStream<DataResult> {
        _data.changed$.stream
    }

    /// Stream of changes for a specific key.
    public func keyStream(_ key: String) -> AsyncStream<DataResult> {
        _data.key$(key).stream
    }

    // MARK: - Pool

    /// Access the pool matchmaking manager.
    public var pool: Pool { _pool }

    /// Enter a matchmaking pool with the ad-hoc (legacy) client-config form: the
    /// client names the pool and supplies its config. Works in implicit and
    /// non-lockdown declared Projects (spec §7.3).
    @discardableResult
    public func enterPool(_ options: PoolEnterOptions, pool poolName: String) async throws -> StarfishFrame {
        try await _pool.enter(options, pool: poolName)
    }

    /// Enter a matchmaking pool by referencing a declared policy (spec §7.3): the
    /// policy owns `mode`/`groupSize`/`filter`. Omit `policy` to use the
    /// Project's default policy.
    @discardableResult
    public func enterPool(_ options: PoolPolicyEnterOptions = PoolPolicyEnterOptions()) async throws -> StarfishFrame {
        try await _pool.enter(options)
    }

    /// Leave a matchmaking pool.
    public func leavePool(_ poolName: String) throws {
        try _pool.leave(pool: poolName)
    }

    /// Pool members as an AsyncStream.
    public var poolMembers: AsyncStream<[PoolMember]> {
        _pool.members$.stream
    }

    /// Pool match events as an AsyncStream.
    public var poolMatched: AsyncStream<PoolMatchResult> {
        _pool.matched$.stream
    }

    // MARK: - Events

    /// Get an AsyncStream of events, optionally filtered.
    public func events(filter: EventFilter? = nil) -> AsyncStream<StarfishFrame> {
        _events.events$(filter: filter).stream
    }

    /// Subscribe to all events with a callback.
    @discardableResult
    public func on(_ callback: @escaping @Sendable (StarfishFrame) -> Void) -> Unsubscribe {
        _events.subscribe(callback)
    }

    /// Schedule a callback at a specific server time.
    @discardableResult
    public func at(serverTime: Int, callback: @escaping @Sendable () -> Void) -> Task<Void, Never> {
        clock.at(serverTime: serverTime, callback: callback)
    }
}
