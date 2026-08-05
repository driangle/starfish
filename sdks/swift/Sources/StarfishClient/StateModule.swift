import Foundation

/// Shared, versioned key/value state scoped to the session or the client
/// (spec §12). Reachable via `StarfishClient.state`.
public final class StateModule: @unchecked Sendable {
    private let connection: Connection
    private let session: Session
    private var keyStreams: [String: EventStream<StateResult>] = [:]

    // Per-connection subscription set (§12.4). Empty means "firehose": every
    // session-scoped change is delivered. Guarded by `lock` since changes arrive
    // on the receive loop while callers mutate the set from other tasks.
    private let lock = NSLock()
    private var subscribedKeys: Set<String> = []
    private var subscribedPrefixes: Set<String> = []

    // Internal reactive backing; the public surface exposes AsyncStream views.
    let changed$ = EventStream<StateResult>()

    /// Emits every shared-state change observed in the session.
    public var changes: AsyncStream<StateResult> { changed$.stream }

    /// Emits changes for a specific key.
    public func changes(forKey key: String) -> AsyncStream<StateResult> {
        key$(key).stream
    }

    init(connection: Connection, session: Session) {
        self.connection = connection
        self.session = session
    }

    func handleFrame(_ frame: StarfishFrame) {
        guard frame.header.resource == "state" && frame.header.method == "changed" else { return }
        guard let payload = frame.payload else { return }

        guard let key = payload["key"]?.value as? String,
              let scopeStr = payload["scope"]?.value as? String,
              let scope = StateScope(rawValue: scopeStr),
              let version = payload["version"]?.value as? Int else { return }

        // Apply the per-key subscription filter (§12.4) before fanning out.
        guard delivers(key: key, scope: scope) else { return }

        let result = StateResult(
            key: key,
            scope: scope,
            value: payload["value"],
            version: version
        )
        changed$.emit(result)
        keyStreams[key]?.emit(result)
    }

    func key$(_ key: String) -> EventStream<StateResult> {
        if let existing = keyStreams[key] {
            return existing
        }
        let stream = EventStream<StateResult>()
        keyStreams[key] = stream
        return stream
    }

    /// Applies a state operation and returns the resulting value + version.
    public func set(_ options: SetOptions) async throws -> StateResult {
        let sessionName = try session.require()

        if let value = options.value {
            let json = try encodePayload(value)
            try validatePayloadSize(json, limit: Limits.maxStateValueSize, label: "State value")
        }

        var payload: [String: AnyCodable] = [
            "key": AnyCodable(options.key),
            "scope": AnyCodable(options.scope.rawValue),
            "op": AnyCodable(options.op.rawValue),
        ]
        if let value = options.value {
            payload["value"] = value
        }
        if let expectedVersion = options.expectedVersion {
            payload["expectedVersion"] = AnyCodable(expectedVersion)
        }

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "sset"),
                resource: "state",
                method: "set",
                kind: .request,
                session: sessionName
            ),
            payload: payload
        )

        let response = try await connection.sendAndWait(frame)
        return StateResult(
            key: response.payloadString("key") ?? options.key,
            scope: StateScope(rawValue: response.payloadString("scope") ?? options.scope.rawValue) ?? options.scope,
            value: response.payload?["value"],
            version: response.payloadInt("version") ?? 0
        )
    }

    /// Reads the current value + version for a key in the given scope.
    public func get(key: String, scope: StateScope) async throws -> StateResult {
        let sessionName = try session.require()

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "sget"),
                resource: "state",
                method: "get",
                kind: .request,
                session: sessionName
            ),
            payload: [
                "key": AnyCodable(key),
                "scope": AnyCodable(scope.rawValue),
            ]
        )

        let response = try await connection.sendAndWait(frame)
        return StateResult(
            key: response.payloadString("key") ?? key,
            scope: StateScope(rawValue: response.payloadString("scope") ?? scope.rawValue) ?? scope,
            value: response.payload?["value"],
            version: response.payloadInt("version") ?? 0
        )
    }

    // MARK: - Per-key subscription (§12.4)

    /// Registers a per-key/prefix subscription for `session`-scoped state (§12.4).
    /// At least one key or prefix is required. Repeated calls are additive: the
    /// connection's subscription set becomes the union of everything registered.
    /// Once any subscription is active, `state/changed` events (and the
    /// ``changes`` / ``changes(forKey:)`` streams) fire only for keys that match a
    /// subscribed key exactly or start with a subscribed prefix.
    public func subscribe(_ options: StateSubscribeOptions) async throws {
        guard !options.keys.isEmpty || !options.prefixes.isEmpty else {
            throw StarfishError(
                code: .validationError,
                message: "state.subscribe requires at least one key or prefix"
            )
        }
        _ = try session.require()

        let frame = subscriptionFrame(method: "subscribe", keys: options.keys, prefixes: options.prefixes)
        _ = try await connection.sendAndWait(frame)

        lock.lock()
        subscribedKeys.formUnion(options.keys)
        subscribedPrefixes.formUnion(options.prefixes)
        lock.unlock()
    }

    /// Removes specific keys and/or prefixes from the subscription set. Omitting
    /// both clears **all** state subscriptions for the connection, restoring the
    /// firehose. Idempotent (§12.4): removing something never subscribed is a
    /// no-op. Delivery is fire-and-forget, mirroring topic unsubscribe; the local
    /// set is updated regardless.
    public func unsubscribe(_ options: StateSubscribeOptions = StateSubscribeOptions()) throws {
        _ = try session.require()
        let frame = subscriptionFrame(method: "unsubscribe", keys: options.keys, prefixes: options.prefixes)
        try connection.send(frame)

        lock.lock()
        if options.keys.isEmpty && options.prefixes.isEmpty {
            subscribedKeys.removeAll()
            subscribedPrefixes.removeAll()
        } else {
            subscribedKeys.subtract(options.keys)
            subscribedPrefixes.subtract(options.prefixes)
        }
        lock.unlock()
    }

    /// Re-establishes the current subscription set on a new connection.
    /// Subscriptions are per-connection (§12.4), so this runs after a
    /// reconnect/resume. It sends a single additive `state/subscribe` carrying the
    /// full set and is best-effort: a failure does not abort recovery, and an
    /// empty set is a no-op.
    func resubscribe() {
        lock.lock()
        let keys = Array(subscribedKeys)
        let prefixes = Array(subscribedPrefixes)
        lock.unlock()

        guard !keys.isEmpty || !prefixes.isEmpty else { return }

        let frame = subscriptionFrame(method: "subscribe", keys: keys, prefixes: prefixes)
        Task { [weak self] in
            _ = try? await self?.connection.sendAndWait(frame)
        }
    }

    /// Whether a `state/changed` event should reach handlers given the current
    /// subscription set (§12.4): `self`-scoped changes are always delivered; with
    /// no subscription every change is delivered (the firehose); otherwise the key
    /// must match a subscribed key exactly or start with a subscribed prefix.
    private func delivers(key: String, scope: StateScope) -> Bool {
        if scope == .self {
            return true
        }
        lock.lock()
        defer { lock.unlock() }
        if subscribedKeys.isEmpty && subscribedPrefixes.isEmpty {
            return true
        }
        if subscribedKeys.contains(key) {
            return true
        }
        return subscribedPrefixes.contains { key.hasPrefix($0) }
    }

    /// Builds a `state/subscribe` or `state/unsubscribe` request. Keys and prefixes
    /// are included only when non-empty; scope is always `session` (§12.4).
    private func subscriptionFrame(method: String, keys: [String], prefixes: [String]) -> StarfishFrame {
        var payload: [String: AnyCodable] = ["scope": AnyCodable(StateScope.session.rawValue)]
        if !keys.isEmpty {
            payload["keys"] = AnyCodable(keys)
        }
        if !prefixes.isEmpty {
            payload["prefixes"] = AnyCodable(prefixes)
        }
        return StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "ssub"),
                resource: "state",
                method: method,
                kind: .request,
                session: session.current
            ),
            payload: payload
        )
    }
}
