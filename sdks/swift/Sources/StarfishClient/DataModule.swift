import Foundation

/// Shared, versioned key/value data scoped to the session or the client
/// (spec §8). Reachable via `StarfishClient.data`.
public final class DataModule: @unchecked Sendable {
    private let connection: Connection
    private let session: Session
    private var dataStreams: [String: EventStream<DataResult>] = [:]

    // Per-connection subscription set (§12.4). Empty means "firehose": every
    // session-scoped change is delivered. Guarded by `lock` since changes arrive
    // on the receive loop while callers mutate the set from other tasks.
    private let lock = NSLock()
    private var subscribedKeys: Set<String> = []
    private var subscribedPrefixes: Set<String> = []

    // Internal reactive backing; the public surface exposes AsyncStream views.
    let changed$ = EventStream<DataResult>()

    /// Emits every shared-data change observed in the session.
    public var changes: AsyncStream<DataResult> { changed$.stream }

    /// Emits changes for a specific key.
    public func changes(forKey key: String) -> AsyncStream<DataResult> {
        key$(key).stream
    }

    init(connection: Connection, session: Session) {
        self.connection = connection
        self.session = session
    }

    func handleFrame(_ frame: StarfishFrame) {
        guard frame.header.resource == "data" && frame.header.method == "changed" else { return }
        guard let payload = frame.payload else { return }

        guard let key = payload["key"]?.value as? String,
              let scopeStr = payload["scope"]?.value as? String,
              let scope = DataScope(rawValue: scopeStr),
              let version = payload["version"]?.value as? Int else { return }

        // Apply the per-key subscription filter (§12.4) before fanning out.
        guard delivers(key: key, scope: scope) else { return }

        let result = DataResult(
            key: key,
            scope: scope,
            data: payload["data"],
            version: version
        )
        changed$.emit(result)
        dataStreams[key]?.emit(result)
    }

    func key$(_ key: String) -> EventStream<DataResult> {
        if let existing = dataStreams[key] {
            return existing
        }
        let stream = EventStream<DataResult>()
        dataStreams[key] = stream
        return stream
    }

    /// Applies a data operation and returns the resulting value + version.
    public func save(_ options: SaveOptions) async throws -> DataResult {
        let sessionName = try session.require()

        if let data = options.data {
            let json = try encodePayload(data)
            try validatePayloadSize(json, limit: Limits.maxDataValueSize, label: "Data value")
        }

        var payload: [String: AnyCodable] = [
            "key": AnyCodable(options.key),
            "scope": AnyCodable(options.scope.rawValue),
            "op": AnyCodable(options.op.rawValue),
        ]
        if let data = options.data {
            payload["data"] = data
        }
        if let expectedVersion = options.expectedVersion {
            payload["expectedVersion"] = AnyCodable(expectedVersion)
        }

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "dsave"),
                resource: "data",
                method: "save",
                kind: .request,
                session: sessionName
            ),
            payload: payload
        )

        let response = try await connection.sendAndWait(frame)
        return DataResult(
            key: response.payloadString("key") ?? options.key,
            scope: DataScope(rawValue: response.payloadString("scope") ?? options.scope.rawValue) ?? options.scope,
            data: response.payload?["data"],
            version: response.payloadInt("version") ?? 0
        )
    }

    /// Reads the current value + version for a key in the given scope.
    public func get(key: String, scope: DataScope) async throws -> DataResult {
        let sessionName = try session.require()

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "dget"),
                resource: "data",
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
        return DataResult(
            key: response.payloadString("key") ?? key,
            scope: DataScope(rawValue: response.payloadString("scope") ?? scope.rawValue) ?? scope,
            data: response.payload?["data"],
            version: response.payloadInt("version") ?? 0
        )
    }

    // MARK: - Per-key subscription (§12.4)

    /// Registers a per-key/prefix subscription for `session`-scoped data (§12.4).
    /// At least one key or prefix is required. Repeated calls are additive: the
    /// connection's subscription set becomes the union of everything registered.
    /// Once any subscription is active, `data/changed` events (and the
    /// ``changes`` / ``changes(forKey:)`` streams) fire only for keys that match a
    /// subscribed key exactly or start with a subscribed prefix.
    public func subscribe(_ options: DataSubscribeOptions) async throws {
        guard !options.keys.isEmpty || !options.prefixes.isEmpty else {
            throw StarfishError(
                code: .validationError,
                message: "data.subscribe requires at least one key or prefix"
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
    /// both clears **all** data subscriptions for the connection, restoring the
    /// firehose. Idempotent (§12.4): removing something never subscribed is a
    /// no-op. Delivery is fire-and-forget, mirroring topic unsubscribe; the local
    /// set is updated regardless.
    public func unsubscribe(_ options: DataSubscribeOptions = DataSubscribeOptions()) throws {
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
    /// reconnect/resume. It sends a single additive `data/subscribe` carrying the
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

    /// Whether a `data/changed` event should reach handlers given the current
    /// subscription set (§12.4): `self`-scoped changes are always delivered; with
    /// no subscription every change is delivered (the firehose); otherwise the key
    /// must match a subscribed key exactly or start with a subscribed prefix.
    private func delivers(key: String, scope: DataScope) -> Bool {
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

    /// Builds a `data/subscribe` or `data/unsubscribe` request. Keys and prefixes
    /// are included only when non-empty; scope is always `session` (§12.4).
    private func subscriptionFrame(method: String, keys: [String], prefixes: [String]) -> StarfishFrame {
        var payload: [String: AnyCodable] = ["scope": AnyCodable(DataScope.session.rawValue)]
        if !keys.isEmpty {
            payload["keys"] = AnyCodable(keys)
        }
        if !prefixes.isEmpty {
            payload["prefixes"] = AnyCodable(prefixes)
        }
        return StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "dsub"),
                resource: "data",
                method: method,
                kind: .request,
                session: session.current
            ),
            payload: payload
        )
    }
}
