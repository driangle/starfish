import Foundation

/// Default request timeout in seconds.
let defaultRequestTimeout: TimeInterval = 10.0

/// Manages WebSocket connection lifecycle, handshake, and reconnection.
///
/// Internal: consumers drive the connection through `StarfishClient`, never
/// directly. Exposing this type would let callers bypass every client invariant.
final class Connection: @unchecked Sendable {
    private let options: StarfishClientOptions
    private var ws: (any WebSocketTransport)?
    private let pending = PendingRequests()
    let idGen = FrameIDGenerator()
    private var reconnectAttempt = 0
    private var reconnectTask: Task<Void, Never>?
    private var receiveTask: Task<Void, Never>?
    private var intentionalClose = false

    /// Project declared at handshake (spec §3.5.1); defaults to the option value
    /// and can be overridden before `connect()` via `setProject`.
    private var declaredProject: String?

    // State from server.welcome
    private(set) var clientId: String?
    /// Effective Project assigned by the server (spec §3.5), echoed in the welcome.
    private(set) var project: String?
    private var resumeToken: String?
    private(set) var heartbeatInterval: TimeInterval = 15.0
    private var serverTime: Int?

    let state$ = Observable<ConnectionState>(.disconnected)
    let frames$ = EventStream<StarfishFrame>()

    /// Invoked with the welcome frame after every successful handshake (initial
    /// and reconnect). Used to surface server-provided RTC/ICE configuration.
    var onWelcome: (@Sendable (StarfishFrame) -> Void)?

    init(options: StarfishClientOptions) {
        self.options = options
        self.declaredProject = options.project
    }

    /// Override the Project declared at the next handshake (spec §3.5.1). Must be
    /// called before `connect()`; the `join(project:)` sugar uses this.
    func setProject(_ project: String) {
        declaredProject = project
    }

    @discardableResult
    func connect() async throws -> StarfishFrame {
        intentionalClose = false
        state$.set(.connecting)

        ws = createWebSocket()

        // Start receive loop
        startReceiveLoop()

        // Perform handshake
        do {
            let welcome = try await doHandshake()
            return welcome
        } catch {
            state$.set(.disconnected)
            receiveTask?.cancel()
            receiveTask = nil
            throw error
        }
    }

    func disconnect() {
        intentionalClose = true
        cancelReconnect()
        pending.rejectAll(error: StarfishError(code: .disconnected, message: "Client disconnected"))
        receiveTask?.cancel()
        receiveTask = nil

        if let ws = ws {
            Task {
                await ws.close(code: .normalClosure)
            }
            self.ws = nil
        }

        state$.set(.disconnected)
    }

    func send(_ frame: StarfishFrame) throws {
        guard let ws = ws else {
            throw StarfishError(code: .notConnected, message: "Not connected")
        }
        let json = try encodeFrame(frame)
        Task {
            try? await ws.send(json)
        }
    }

    func sendAndWait(_ frame: StarfishFrame, timeout: TimeInterval = 10.0) async throws -> StarfishFrame {
        let promise = Task {
            try await pending.add(messageId: frame.header.id, timeout: timeout)
        }
        try send(frame)
        return try await promise.value
    }

    // MARK: - Private

    private func createWebSocket() -> any WebSocketTransport {
        if let factory = options.webSocketFactory {
            return factory(options.server)
        }
        return URLSessionWebSocketTransport(url: options.server)
    }

    private func startReceiveLoop() {
        receiveTask?.cancel()
        receiveTask = Task { [weak self] in
            guard let self = self, let ws = self.ws else { return }
            while !Task.isCancelled {
                do {
                    let text = try await ws.receive()
                    let frame = try decodeFrame(text)
                    if !self.pending.resolve(frame: frame) {
                        self.frames$.emit(frame)
                    }
                } catch {
                    if !Task.isCancelled {
                        self.handleClose()
                    }
                    return
                }
            }
        }
    }

    private func doHandshake() async throws -> StarfishFrame {
        let hello = StarfishFrame(
            header: StarfishHeader(
                version: 1,
                id: idGen.nextId(prefix: "hello"),
                resource: "client",
                method: "hello",
                kind: .request,
                timestamp: Int(Date().timeIntervalSince1970 * 1000)
            ),
            payload: buildHelloPayload()
        )

        let welcome = try await sendAndWait(hello)

        clientId = welcome.payloadString("clientId")
        project = welcome.payloadString("project") ?? project
        resumeToken = welcome.payloadString("resumeToken")
        if let hbInterval = welcome.payloadInt("heartbeatInterval") {
            heartbeatInterval = TimeInterval(hbInterval) / 1000.0
        }
        serverTime = welcome.payloadInt("serverTime")
        reconnectAttempt = 0
        onWelcome?(welcome)
        state$.set(.connected)

        return welcome
    }

    private func buildHelloPayload() -> [String: AnyCodable] {
        let capabilities: [String: Any] = ["rtc": options.rtc != nil]

        if let token = resumeToken {
            return [
                "versions": AnyCodable([1]),
                "resumeToken": AnyCodable(token),
                "capabilities": AnyCodable(capabilities),
            ]
        }

        var payload: [String: AnyCodable] = [
            "versions": AnyCodable([1]),
            "client": AnyCodable([
                "name": options.client?.name ?? "starfish-client",
                "role": options.client?.role ?? "default",
                "meta": options.client?.meta?.mapValues { $0.value } ?? [:],
            ] as [String: Any]),
            "capabilities": AnyCodable(capabilities),
        ]

        // Send the project only when declared; the server defaults a missing
        // project to the reserved "default" Project (spec §3.5).
        if let project = declaredProject {
            payload["project"] = AnyCodable(project)
        }

        if let auth = options.auth {
            // Only include `token` when present -- a nil Optional<String> boxed as
            // Any cannot be JSON-encoded and would break the handshake.
            var authPayload: [String: Any] = ["type": auth.type]
            if let token = auth.token {
                authPayload["token"] = token
            }
            payload["auth"] = AnyCodable(authPayload)
        } else {
            payload["auth"] = AnyCodable(["type": "none"] as [String: Any])
        }

        return payload
    }

    private func handleClose() {
        ws = nil
        receiveTask?.cancel()
        receiveTask = nil

        if intentionalClose {
            state$.set(.disconnected)
            return
        }

        pending.rejectAll(error: StarfishError(code: .connectionFailed, message: "Connection lost"))
        scheduleReconnect()
    }

    private func scheduleReconnect() {
        let opts = options.reconnect ?? .defaults

        if !opts.enabled || reconnectAttempt >= opts.maxRetries {
            state$.set(.disconnected)
            return
        }

        state$.set(.reconnecting)

        let delay = min(
            opts.baseDelay * pow(2.0, Double(reconnectAttempt)) + Double.random(in: 0...opts.baseDelay),
            opts.maxDelay
        )
        reconnectAttempt += 1

        reconnectTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
            guard !Task.isCancelled else { return }
            do {
                try await self?.connect()
            } catch {
                // handleClose will schedule the next attempt
            }
        }
    }

    private func cancelReconnect() {
        reconnectTask?.cancel()
        reconnectTask = nil
    }
}
