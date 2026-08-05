import Foundation

/// Main entry point for the Starfish SDK.
///
/// Composes all domain modules and provides a unified API for
/// connection management, sessions, topics, messaging, presence,
/// shared state, clock synchronization, and events.
public final class StarfishClient: @unchecked Sendable {
    private let connection: Connection
    private let heartbeat: Heartbeat
    private let _events: Events
    private let _session: Session
    private let _topics: Topics
    private let _messaging: Messaging
    private let _presence: Presence
    private let _state: StateModule
    private let _pool: Pool
    private let _rtc: RTCManager?
    private let _rtcFacade: RTC?
    private let _media: Media?
    private var scheduledDelivery: ScheduledDelivery!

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
        self._state = StateModule(connection: connection, session: session)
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

        // Public RTC facade; nil mirrors "RTC not enabled" like `media`.
        self._rtcFacade = _rtc.map { RTC(manager: $0) }

        self.scheduledDelivery = ScheduledDelivery(clock: clock) { [weak self] frame in
            self?.dispatchFrameNow(frame)
        }

        // Route frames delivered over RTC data channels back through the normal
        // dispatch path, and feed server-provided ICE config from the welcome.
        _rtc?.onFrame = { [weak self] frame in self?.scheduledDelivery.handle(frame) }
        connection.onWelcome = { [weak self] welcome in self?.handleWelcome(welcome) }

        connection.frames$.subscribe { [weak self] frame in
            self?.scheduledDelivery.handle(frame)
        }

        connection.state$.subscribe { [weak self] state in
            if state == .connected {
                self?.heartbeat.start()
                self?.clock.resume()
            } else {
                self?.heartbeat.stop()
                self?.clock.pause()
            }
        }
    }

    private func dispatchFrameNow(_ frame: StarfishFrame) {
        if frame.header.resource == "rtc" {
            _rtc?.handleSignal(frame)
            return
        }
        _events.dispatch(frame)
        _session.handleFrame(frame)
        _topics.handleFrame(frame)
        _presence.handleFrame(frame)
        _state.handleFrame(frame)
        _pool.handleFrame(frame)
        _media?.handleFrame(frame)
    }

    /// Runs after every successful handshake (initial and reconnect): feeds
    /// server-provided ICE servers into the RTC manager, and — on a successful
    /// resume — re-establishes state subscriptions.
    ///
    /// A successful resume (`resumed: true`) restores session/pool/topic
    /// memberships server-side, but per-key state subscriptions are per-connection
    /// and are dropped even across a resume (§12.4), so they must be replayed.
    /// On a fresh welcome or a failed/expired resume (`resumed` absent or false)
    /// there is no prior session membership to subscribe against — the caller must
    /// re-join and re-subscribe explicitly (§3.3) — so re-subscription is skipped.
    private func handleWelcome(_ welcome: StarfishFrame) {
        if let rtc = _rtc {
            rtc.setICEServers(parseICEServers(welcome.payloadValue("iceServers")))
        }
        if welcome.payloadBool("resumed") == true {
            _state.resubscribe()
        }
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
        scheduledDelivery.clear()
        _presence.clear()
        // RTC connections are always invalidated on WebSocket disconnect.
        _rtc?.closeAll()
        connection.disconnect()
    }

    // MARK: - WebRTC

    /// The WebRTC data plane (spec §15), or `nil` when RTC was not enabled via
    /// `RTCOptions`. Use it to open peer connections and send over data channels.
    public var rtc: RTC? { _rtcFacade }

    /// The realtime media plane (spec §18, RFC 0001), or `nil` when RTC is not
    /// enabled. Use it to `share` local tracks and receive remote streams.
    public var media: Media? { _media }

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
        let response = try await _session.join(session: session, options: options)
        // Presence sync-on-join (§6.5): seed peer presence from the join response
        // so the presence map reflects where everyone already is without waiting
        // for the next presence.updated event.
        _presence.seed(_session.clients$.value)
        return response
    }

    /// Leave the current session.
    public func leave() throws {
        _presence.clear()
        try _session.leave()
    }

    // MARK: - Subsystems

    /// Pub/sub topics (spec §17).
    public var topics: Topics { _topics }

    /// Direct messaging and broadcast (spec §12).
    public var messaging: Messaging { _messaging }

    /// Client presence (spec §11).
    public var presence: Presence { _presence }

    /// Shared, versioned key/value state (spec §12).
    public var state: StateModule { _state }

    /// Pool matchmaking (spec §7).
    public var pool: Pool { _pool }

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

    /// Schedule a callback at a specific server time. Returns an ``Unsubscribe``
    /// that cancels the pending callback.
    @discardableResult
    public func at(serverTime: Int, callback: @escaping @Sendable () -> Void) -> Unsubscribe {
        clock.at(serverTime: serverTime, callback: callback)
    }
}
