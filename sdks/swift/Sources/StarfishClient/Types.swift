import Foundation

// MARK: - AnyCodable

/// Type-erased Codable wrapper for arbitrary JSON values.
public struct AnyCodable: Sendable, Equatable {
    public let value: Any

    public init(_ value: Any) {
        self.value = value
    }

    public static func == (lhs: AnyCodable, rhs: AnyCodable) -> Bool {
        // Compare via JSON serialization with sorted keys for deterministic output
        guard let lhsData = try? JSONSerialization.data(withJSONObject: lhs.jsonValue, options: .sortedKeys),
              let rhsData = try? JSONSerialization.data(withJSONObject: rhs.jsonValue, options: .sortedKeys) else {
            return false
        }
        return lhsData == rhsData
    }

    /// Returns a value suitable for JSONSerialization.
    var jsonValue: Any {
        switch value {
        case let v as AnyCodable:
            return v.jsonValue
        case let dict as [String: Any]:
            return dict.mapValues { AnyCodable($0).jsonValue }
        case let arr as [Any]:
            return arr.map { AnyCodable($0).jsonValue }
        default:
            return value
        }
    }
}

// MARK: - AnyCodable typed accessors

/// Typed reads over the type-erased `value`, so callers don't cast `as? T` at
/// every use site. Each returns `nil` when the boxed value isn't of that type.
/// `value` stays `Any` (hence `AnyCodable`'s `@unchecked`-style `Sendable`
/// conformance rests on the boxed value being an immutable JSON value).
extension AnyCodable {
    /// The boxed value as a `String`, or `nil`.
    public var stringValue: String? { value as? String }

    /// The boxed value as an `Int`, or `nil`.
    public var intValue: Int? { value as? Int }

    /// The boxed value as a `Bool`, or `nil`.
    public var boolValue: Bool? { value as? Bool }

    /// The boxed value as a `Double`, or `nil`. A whole-number JSON value that
    /// decoded as `Int` is promoted, since JSON does not distinguish the two.
    public var doubleValue: Double? {
        if let double = value as? Double { return double }
        if let int = value as? Int { return Double(int) }
        return nil
    }

    /// The boxed value as an array of `AnyCodable`, or `nil` if it isn't an array.
    public var arrayValue: [AnyCodable]? {
        (value as? [Any])?.map { AnyCodable($0) }
    }

    /// The boxed value as a `[String: AnyCodable]` object, or `nil` if it isn't one.
    public var dictValue: [String: AnyCodable]? {
        (value as? [String: Any])?.mapValues { AnyCodable($0) }
    }
}

extension AnyCodable: Codable {
    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self.value = NSNull()
        } else if let bool = try? container.decode(Bool.self) {
            self.value = bool
        } else if let int = try? container.decode(Int.self) {
            self.value = int
        } else if let double = try? container.decode(Double.self) {
            self.value = double
        } else if let string = try? container.decode(String.self) {
            self.value = string
        } else if let array = try? container.decode([AnyCodable].self) {
            self.value = array.map(\.value)
        } else if let dict = try? container.decode([String: AnyCodable].self) {
            self.value = dict.mapValues(\.value)
        } else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Unsupported JSON value")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch value {
        case is NSNull:
            try container.encodeNil()
        case let v as Bool:
            try container.encode(v)
        case let v as Int:
            try container.encode(v)
        case let v as Double:
            try container.encode(v)
        case let v as String:
            try container.encode(v)
        case let v as [Any]:
            try container.encode(v.map { AnyCodable($0) })
        case let v as [String: Any]:
            try container.encode(v.mapValues { AnyCodable($0) })
        default:
            throw EncodingError.invalidValue(value, .init(codingPath: encoder.codingPath, debugDescription: "Unsupported type: \(type(of: value))"))
        }
    }
}

extension AnyCodable: ExpressibleByStringLiteral {
    public init(stringLiteral value: String) { self.value = value }
}

extension AnyCodable: ExpressibleByIntegerLiteral {
    public init(integerLiteral value: Int) { self.value = value }
}

extension AnyCodable: ExpressibleByFloatLiteral {
    public init(floatLiteral value: Double) { self.value = value }
}

extension AnyCodable: ExpressibleByBooleanLiteral {
    public init(booleanLiteral value: Bool) { self.value = value }
}

extension AnyCodable: ExpressibleByNilLiteral {
    public init(nilLiteral: ()) { self.value = NSNull() }
}

extension AnyCodable: ExpressibleByArrayLiteral {
    public init(arrayLiteral elements: AnyCodable...) { self.value = elements.map(\.value) }
}

extension AnyCodable: ExpressibleByDictionaryLiteral {
    public init(dictionaryLiteral elements: (String, AnyCodable)...) {
        self.value = Dictionary(uniqueKeysWithValues: elements.map { ($0.0, $0.1.value) })
    }
}

// MARK: - Frame Target

/// Represents the `to` field which can be a single client ID or multiple.
public enum FrameTarget: Sendable, Equatable {
    case single(String)
    case multiple([String])
}

extension FrameTarget: Codable {
    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let single = try? container.decode(String.self) {
            self = .single(single)
        } else if let multiple = try? container.decode([String].self) {
            self = .multiple(multiple)
        } else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Expected string or [string] for 'to'")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .single(let id):
            try container.encode(id)
        case .multiple(let ids):
            try container.encode(ids)
        }
    }
}

// MARK: - Enums

/// Whether a frame is a request, a response to one, or a fire-and-forget event
/// (spec §2).
public enum FrameKind: String, Sendable, Codable {
    /// A request expecting a matching response.
    case request
    /// A response correlated to a request by `replyTo`.
    case response
    /// A one-way event with no response.
    case event
}

/// The transport a frame travelled over: the WebSocket control plane or a
/// WebRTC data channel.
public enum TransportKind: String, Sendable, Codable {
    /// WebSocket.
    case ws
    /// WebRTC data channel.
    case rtc
}

/// The lifecycle state of the client's connection to the server.
public enum ConnectionState: String, Sendable {
    /// Not connected and not attempting to connect.
    case disconnected
    /// Establishing the initial connection.
    case connecting
    /// Connected and handshake complete.
    case connected
    /// The connection dropped and is being re-established.
    case reconnecting
}

/// Delivery reliability for a message (spec §14). `latest` keeps only the most
/// recent value, dropping superseded ones.
public enum Reliability: String, Sendable, Codable {
    /// In-order delivery over the connection's reliable lane. Connection-scoped:
    /// frames in flight during a reconnect may be lost, and are not retransmitted
    /// (spec §5.3).
    case reliable
    /// Best-effort; may be dropped.
    case unreliable
    /// Best-effort, keeping only the latest value.
    case latest
}

/// Whether messages must be delivered in send order (spec §14).
public enum Ordering: String, Sendable, Codable {
    /// Delivered in the order sent.
    case ordered
    /// May arrive out of order.
    case unordered
}

/// The transport a caller prefers for a message; `auto` lets the SDK choose
/// (spec §14).
public enum PreferredTransport: String, Sendable, Codable {
    /// Prefer the WebSocket.
    case ws
    /// Prefer a WebRTC data channel.
    case rtc
    /// Let the SDK pick based on availability.
    case auto
}

/// Relative scheduling priority for a message (spec §14).
public enum Priority: String, Sendable, Codable {
    case low
    case normal
    case high
    case critical
}

/// A shared-state mutation operation (spec §12). Set/list/counter variants apply
/// a CRDT-style delta rather than replacing the whole value.
public enum StateOp: String, Sendable, Codable {
    /// Replace the value wholesale.
    case replace
    /// Deep-merge into the existing object.
    case merge
    /// Add an element to a set.
    case setAdd = "set.add"
    /// Remove an element from a set.
    case setRemove = "set.remove"
    /// Append an element to a list.
    case listAdd = "list.add"
    /// Remove an element from a list.
    case listRemove = "list.remove"
    /// Increment (or decrement) a counter.
    case counterAdd = "counter.add"
    /// Delete the key.
    case delete
}

/// The visibility scope of a shared-state key (spec §12): private to this client
/// or shared across the session.
public enum StateScope: String, Sendable, Codable {
    /// Visible only to the owning client.
    case `self`
    /// Shared with every client in the session.
    case session
}

// MARK: - Option structs

public struct DeliveryOptions: Sendable, Codable {
    public var reliability: Reliability?
    public var ordering: Ordering?
    public var preferTransport: PreferredTransport?
    public var fallback: Bool?
    public var includeSelf: Bool?
    public var requireAck: Bool?

    public init(
        reliability: Reliability? = nil,
        ordering: Ordering? = nil,
        preferTransport: PreferredTransport? = nil,
        fallback: Bool? = nil,
        includeSelf: Bool? = nil,
        requireAck: Bool? = nil
    ) {
        self.reliability = reliability
        self.ordering = ordering
        self.preferTransport = preferTransport
        self.fallback = fallback
        self.includeSelf = includeSelf
        self.requireAck = requireAck
    }
}

public struct HeaderOptions: Sendable {
    public var delivery: DeliveryOptions?
    public var priority: Priority?
    public var ttl: Int?
    /// Server time (milliseconds since epoch) at which receivers should surface
    /// this message (§22.3).
    public var execAt: Int?
    public var meta: [String: AnyCodable]?

    public init(
        delivery: DeliveryOptions? = nil,
        priority: Priority? = nil,
        ttl: Int? = nil,
        execAt: Int? = nil,
        meta: [String: AnyCodable]? = nil
    ) {
        self.delivery = delivery
        self.priority = priority
        self.ttl = ttl
        self.execAt = execAt
        self.meta = meta
    }
}

/// Options for a topic publish, adding retained-message support (§8.4).
public struct PublishOptions: Sendable {
    /// Caches this message as the topic's last value and replays it to every
    /// future subscriber the moment it subscribes (§8.4). Publish with
    /// `retain: true` and a `null` payload to clear the retained value. A
    /// retained publish is always sent over WebSocket so the server can cache it,
    /// regardless of `delivery.preferTransport`.
    public var retain: Bool
    public var delivery: DeliveryOptions?
    public var priority: Priority?
    public var ttl: Int?
    public var execAt: Int?
    public var meta: [String: AnyCodable]?

    public init(
        retain: Bool = false,
        delivery: DeliveryOptions? = nil,
        priority: Priority? = nil,
        ttl: Int? = nil,
        execAt: Int? = nil,
        meta: [String: AnyCodable]? = nil
    ) {
        self.retain = retain
        self.delivery = delivery
        self.priority = priority
        self.ttl = ttl
        self.execAt = execAt
        self.meta = meta
    }
}

public struct ClientIdentity: Sendable, Codable {
    public var name: String?
    public var role: String?
    public var meta: [String: AnyCodable]?

    public init(name: String? = nil, role: String? = nil, meta: [String: AnyCodable]? = nil) {
        self.name = name
        self.role = role
        self.meta = meta
    }
}

public struct AuthOptions: Sendable, Codable {
    public var type: String
    public var token: String?

    public init(type: String = "none", token: String? = nil) {
        self.type = type
        self.token = token
    }
}

public struct ReconnectOptions: Sendable {
    public var enabled: Bool
    public var maxRetries: Int
    public var baseDelay: TimeInterval
    public var maxDelay: TimeInterval

    public init(
        enabled: Bool = true,
        maxRetries: Int = .max,
        baseDelay: TimeInterval = 1.0,
        maxDelay: TimeInterval = 30.0
    ) {
        self.enabled = enabled
        self.maxRetries = maxRetries
        self.baseDelay = baseDelay
        self.maxDelay = maxDelay
    }

    public static let defaults = ReconnectOptions()
}

public struct StarfishClientOptions: Sendable {
    public var server: URL
    /// Project this connection declares at handshake (spec §3.5). A Project is
    /// the isolation scope plus its declared configuration; all sessions and
    /// pools resolve within it. `nil` means the reserved `"default"` Project
    /// (always implicit). The effective Project assigned by the server is
    /// available via `StarfishClient.project`.
    public var project: String?
    public var client: ClientIdentity?
    public var auth: AuthOptions?
    public var reconnect: ReconnectOptions?
    public var webSocketFactory: WebSocketFactory?
    /// Enables the WebRTC data plane when provided. Advertises the `rtc`
    /// capability during the handshake.
    public var rtc: RTCOptions?

    public init(
        server: URL,
        project: String? = nil,
        client: ClientIdentity? = nil,
        auth: AuthOptions? = nil,
        reconnect: ReconnectOptions? = nil,
        webSocketFactory: WebSocketFactory? = nil,
        rtc: RTCOptions? = nil
    ) {
        self.server = server
        self.project = project
        self.client = client
        self.auth = auth
        self.reconnect = reconnect
        self.webSocketFactory = webSocketFactory
        self.rtc = rtc
    }
}

// MARK: - Session types

/// Shared-state snapshot mode requested on join (§6.5). `.none` (default) omits
/// the state snapshot; `.manifest` returns `{key, version}` per session-scoped
/// key; `.values` returns the full current state inline.
public enum SnapshotStateMode: String, Sendable, Codable {
    case none
    case manifest
    case values
}

/// Requests an opt-in join-time state snapshot (§6.5).
public struct SnapshotOptions: Sendable {
    /// Selects the shared-state snapshot mode. Peer presence is always returned on
    /// the client list regardless.
    public var state: SnapshotStateMode

    public init(state: SnapshotStateMode = .none) {
        self.state = state
    }
}

/// One session-scoped key in the join snapshot (§6.5).
public struct JoinSnapshotEntry: Sendable, Equatable {
    public var key: String
    public var version: Int
    /// The current value. Present only for a `.values` snapshot; `nil` for a
    /// manifest entry, or for a `.values` entry the server capped down to a
    /// manifest entry (§6.5), which the client must fetch explicitly via `get`.
    public var value: AnyCodable?

    public init(key: String, version: Int, value: AnyCodable? = nil) {
        self.key = key
        self.version = version
        self.value = value
    }
}

/// The join response's shared-state snapshot, present only when requested (§6.5).
public struct JoinSnapshot: Sendable, Equatable {
    public var state: [JoinSnapshotEntry]

    public init(state: [JoinSnapshotEntry] = []) {
        self.state = state
    }
}

public struct JoinOptions: Sendable {
    public var name: String?
    public var role: String?
    public var meta: [String: AnyCodable]?
    /// Create the session if it doesn't exist (spec §6.2). `nil` by default,
    /// which the server treats as `false` (join-only); pass `true` for
    /// join-or-create.
    public var create: Bool?
    /// Instantiation discriminator for the session name (spec §6.1). Lets a
    /// stable session name be reused for distinct rooms over time. `nil` means
    /// the `"default"` instance.
    public var instance: String?
    /// Opt-in join-time state snapshot (§6.5). `nil` omits it (no state snapshot);
    /// peer presence comes back on the client list either way.
    public var snapshot: SnapshotOptions?

    public init(
        name: String? = nil,
        role: String? = nil,
        meta: [String: AnyCodable]? = nil,
        create: Bool? = nil,
        instance: String? = nil,
        snapshot: SnapshotOptions? = nil
    ) {
        self.name = name
        self.role = role
        self.meta = meta
        self.create = create
        self.instance = instance
        self.snapshot = snapshot
    }
}

public struct ClientInfo: Sendable, Codable, Identifiable, Equatable {
    public var id: String
    public var name: String?
    public var role: String?
    public var meta: [String: AnyCodable]?
    /// The peer's current presence (§11), when it has set any. Populated from the
    /// join response for presence sync-on-join (§6.5). `nil` for a peer that has
    /// not set presence.
    public var presence: AnyCodable?

    public init(
        id: String,
        name: String? = nil,
        role: String? = nil,
        meta: [String: AnyCodable]? = nil,
        presence: AnyCodable? = nil
    ) {
        self.id = id
        self.name = name
        self.role = role
        self.meta = meta
        self.presence = presence
    }
}

// MARK: - State types

public struct SetOptions: Sendable {
    public var key: String
    public var scope: StateScope
    public var op: StateOp
    public var value: AnyCodable?
    public var expectedVersion: Int?

    public init(key: String, scope: StateScope, op: StateOp, value: AnyCodable? = nil, expectedVersion: Int? = nil) {
        self.key = key
        self.scope = scope
        self.op = op
        self.value = value
        self.expectedVersion = expectedVersion
    }
}

/// Selects the keys and/or prefixes for a per-key state subscription (§12.4).
/// At least one key or prefix must be present when passed to
/// ``StateModule/subscribe(_:)``; ``StateModule/unsubscribe(_:)`` with an empty
/// value clears all subscriptions.
public struct StateSubscribeOptions: Sendable {
    public var keys: [String]
    public var prefixes: [String]

    public init(keys: [String] = [], prefixes: [String] = []) {
        self.keys = keys
        self.prefixes = prefixes
    }
}

public struct StateResult: Sendable, Codable {
    public var key: String
    public var scope: StateScope
    public var value: AnyCodable?
    public var version: Int

    public init(key: String, scope: StateScope, value: AnyCodable? = nil, version: Int) {
        self.key = key
        self.scope = scope
        self.value = value
        self.version = version
    }
}

// MARK: - Pool types

public enum PoolMode: String, Sendable, Codable {
    case auto
    case claim
    case mutual
    case propose
    case delegated
}

public enum PoolRole: String, Sendable, Codable {
    case member
    case matchmaker
}

public struct PoolMember: Sendable, Equatable {
    public var id: String
    public var attributes: [String: AnyCodable]?

    public init(id: String, attributes: [String: AnyCodable]? = nil) {
        self.id = id
        self.attributes = attributes
    }
}

/// Options for the ad-hoc (legacy) `pool/enter` form: the client names the pool
/// and supplies its config. Works in implicit and non-lockdown declared Projects
/// (spec §7.3); rejected with `pool.policy_required`/`project.lockdown` in a
/// locked-down Project.
public struct PoolEnterOptions: Sendable {
    public var groupSize: Int
    public var mode: PoolMode?
    public var role: PoolRole?
    public var attributes: [String: AnyCodable]?
    public var filter: [String: String]?
    public var create: Bool?

    public init(
        groupSize: Int,
        mode: PoolMode? = nil,
        role: PoolRole? = nil,
        attributes: [String: AnyCodable]? = nil,
        filter: [String: String]? = nil,
        create: Bool? = nil
    ) {
        self.groupSize = groupSize
        self.mode = mode
        self.role = role
        self.attributes = attributes
        self.filter = filter
        self.create = create
    }
}

/// Options for the policy-based `pool/enter` form: the client references a
/// declared matchmaking policy by name (or omits it to use the Project's default
/// policy). The policy owns `mode`/`groupSize`/`filter`, so the client cannot set
/// them (spec §7.3, §26.4).
public struct PoolPolicyEnterOptions: Sendable {
    /// Declared policy name. Omit to use the Project's `default` policy;
    /// unmatched → `pool.policy_not_found`, no default declared →
    /// `pool.policy_required`.
    public var policy: String?
    public var role: PoolRole?
    public var attributes: [String: AnyCodable]?

    public init(
        policy: String? = nil,
        role: PoolRole? = nil,
        attributes: [String: AnyCodable]? = nil
    ) {
        self.policy = policy
        self.role = role
        self.attributes = attributes
    }
}

public struct PoolMatchedEvent: Sendable {
    public var pool: String
    public var session: String
    public var peers: [PoolMember]

    public init(pool: String, session: String, peers: [PoolMember]) {
        self.pool = pool
        self.session = session
        self.peers = peers
    }
}

/// A match proposal delivered to the target client in `propose` mode
/// (spec §7.7), carrying the proposer and its attributes.
public struct PoolProposal: Sendable {
    public var pool: String
    public var from: String
    public var attributes: [String: AnyCodable]?

    public init(pool: String, from: String, attributes: [String: AnyCodable]? = nil) {
        self.pool = pool
        self.from = from
        self.attributes = attributes
    }
}

/// Delivered to the claimer when a claim/proposal is rejected by its target
/// (spec §7.7); both sides remain in the pool and may try again.
public struct PoolClaimRejected: Sendable {
    public var pool: String
    public var target: String

    public init(pool: String, target: String) {
        self.pool = pool
        self.target = target
    }
}

/// One assigned group and the session the server minted for it, from a
/// `pool/assign` response (spec §7.8).
public struct PoolAssignedGroup: Sendable {
    public var group: [String]
    public var session: String

    public init(group: [String], session: String) {
        self.group = group
        self.session = session
    }
}

/// The matchmaker's confirmation of a `pool/assign` (delegated mode, spec §7.8):
/// the groups the server accepted and the session each was placed in.
public struct PoolAssignedResult: Sendable {
    public var pool: String
    public var matched: [PoolAssignedGroup]

    public init(pool: String, matched: [PoolAssignedGroup]) {
        self.pool = pool
        self.matched = matched
    }
}

// MARK: - Event filtering

public struct EventFilter: Sendable {
    public var resource: String?
    public var method: String?
    public var topic: String?
    public var from: String?

    public init(resource: String? = nil, method: String? = nil, topic: String? = nil, from: String? = nil) {
        self.resource = resource
        self.method = method
        self.topic = topic
        self.from = from
    }
}

// MARK: - StarfishHeader

public struct StarfishHeader: Sendable, Codable {
    /// Protocol version. Serialized as `v` on the wire.
    public var version: Int?
    public var id: String
    public var resource: String
    public var method: String
    public var kind: FrameKind
    /// Send timestamp in ms since epoch. Serialized as `ts` on the wire.
    public var timestamp: Int?
    public var session: String?
    public var from: String?
    public var to: FrameTarget?
    public var topic: String?
    public var replyTo: String?
    /// Transport a frame was delivered over. This is a local, receive-time
    /// annotation set on inbound RTC frames (see RTCPeerConnection) so topic
    /// receivers can enforce §17 validation. It is never serialized onto the wire
    /// (excluded from `CodingKeys`) and is absent on frames sent to the server.
    public var transport: TransportKind?
    public var delivery: DeliveryOptions?
    public var priority: Priority?
    public var ttl: Int?
    /// Server time at which a receiver should surface this frame (§22.3).
    public var execAt: Int?
    public var meta: [String: AnyCodable]?
    /// On an outbound topic/publish, asks the server to cache the message as the
    /// topic's last value and replay it to future subscribers (§8.4).
    public var retain: Bool?
    /// Set by the server on a delivered topic/message to mark it as a replayed
    /// cached value rather than a live publish (§8.4). Live messages never carry it.
    public var retained: Bool?

    /// Maps the readable Swift property names to their compact wire keys.
    enum CodingKeys: String, CodingKey {
        case version = "v"
        case id, resource, method, kind
        case timestamp = "ts"
        // `transport` is intentionally omitted: it is a local receive-time
        // annotation, never part of the wire envelope (spec §4.9).
        case session, from, to, topic, replyTo, delivery, priority, ttl, execAt, meta
        case retain, retained
    }

    public init(
        version: Int? = nil,
        id: String,
        resource: String,
        method: String,
        kind: FrameKind,
        timestamp: Int? = nil,
        session: String? = nil,
        from: String? = nil,
        to: FrameTarget? = nil,
        topic: String? = nil,
        replyTo: String? = nil,
        transport: TransportKind? = nil,
        delivery: DeliveryOptions? = nil,
        priority: Priority? = nil,
        ttl: Int? = nil,
        execAt: Int? = nil,
        meta: [String: AnyCodable]? = nil,
        retain: Bool? = nil,
        retained: Bool? = nil
    ) {
        self.version = version
        self.id = id
        self.resource = resource
        self.method = method
        self.kind = kind
        self.timestamp = timestamp
        self.session = session
        self.from = from
        self.to = to
        self.topic = topic
        self.replyTo = replyTo
        self.transport = transport
        self.delivery = delivery
        self.priority = priority
        self.ttl = ttl
        self.execAt = execAt
        self.meta = meta
        self.retain = retain
        self.retained = retained
    }
}

// MARK: - StarfishFrame

public struct StarfishFrame: Sendable, Codable {
    public var header: StarfishHeader
    public var payload: [String: AnyCodable]?

    public init(
        header: StarfishHeader,
        payload: [String: AnyCodable]? = nil
    ) {
        self.header = header
        self.payload = payload
    }
}

// MARK: - Frame payload helpers

extension StarfishFrame {
    /// Access a string value from the payload dictionary.
    public func payloadString(_ key: String) -> String? {
        payload?[key]?.stringValue
    }

    /// Access an int value from the payload dictionary.
    public func payloadInt(_ key: String) -> Int? {
        payload?[key]?.intValue
    }

    /// Access a bool value from the payload dictionary.
    public func payloadBool(_ key: String) -> Bool? {
        payload?[key]?.boolValue
    }

    /// Access a nested value from the payload dictionary.
    public func payloadValue(_ key: String) -> Any? {
        payload?[key]?.value
    }

    /// The join-response shared-state snapshot (§6.5), or `nil` when the response
    /// carries none. Peer presence is surfaced separately on the client list.
    public var joinSnapshot: JoinSnapshot? {
        guard let snap = payloadValue("snapshot") as? [String: Any] else { return nil }
        let entries = (snap["state"] as? [[String: Any]] ?? []).compactMap { entry -> JoinSnapshotEntry? in
            guard let key = entry["key"] as? String, let version = entry["version"] as? Int else {
                return nil
            }
            return JoinSnapshotEntry(key: key, version: version, value: entry["value"].map(AnyCodable.init))
        }
        return JoinSnapshot(state: entries)
    }
}
