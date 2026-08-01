import Foundation

/// Manages pool matchmaking: entering/leaving pools, claiming, proposing, and assigning.
public final class Pool: @unchecked Sendable {
    private let connection: Connection
    private let session: Session
    private var currentPool: String?
    private var membersMap: [String: PoolMember] = [:]

    // Internal reactive backing; the public surface exposes AsyncStream views.
    let members$ = Observable<[PoolMember]>([])
    let matched$ = EventStream<PoolMatchedEvent>()
    let proposals$ = EventStream<PoolProposal>()
    let claimRejected$ = EventStream<PoolClaimRejected>()

    /// The current pool roster (snapshot).
    public var members: [PoolMember] { members$.value }

    /// Emits the full pool roster on every membership change.
    public var membersUpdates: AsyncStream<[PoolMember]> { members$.stream }

    /// Emits a `PoolMatchedEvent` each time this client is matched into a session.
    public var matched: AsyncStream<PoolMatchedEvent> { matched$.stream }

    /// Emits a `PoolProposal` each time a peer proposes a match (propose mode).
    public var proposals: AsyncStream<PoolProposal> { proposals$.stream }

    /// Emits a `PoolClaimRejected` each time a claim/proposal this client made is rejected.
    public var claimRejected: AsyncStream<PoolClaimRejected> { claimRejected$.stream }

    init(connection: Connection, session: Session) {
        self.connection = connection
        self.session = session
    }

    /// Enter a matchmaking pool with the ad-hoc (legacy) client-config form: the
    /// client names the pool and supplies its config (spec §7.3).
    @discardableResult
    public func enter(_ poolName: String, options: PoolEnterOptions) async throws -> StarfishFrame {
        var payloadDict: [String: AnyCodable] = [
            "pool": AnyCodable(poolName),
            "groupSize": AnyCodable(options.groupSize),
        ]
        if let mode = options.mode { payloadDict["mode"] = AnyCodable(mode.rawValue) }
        if let role = options.role { payloadDict["role"] = AnyCodable(role.rawValue) }
        if let attributes = options.attributes {
            payloadDict["attributes"] = AnyCodable(attributes.mapValues { $0.value })
        }
        if let filter = options.filter { payloadDict["filter"] = AnyCodable(filter) }
        if let create = options.create { payloadDict["create"] = AnyCodable(create) }

        return try await sendEnter(payload: payloadDict, optimisticPool: poolName)
    }

    /// Enter a matchmaking pool by referencing a declared policy (spec §7.3). The
    /// policy owns `mode`/`groupSize`/`filter`; omit `policy` to use the
    /// Project's default policy. For a default-policy entry the pool name is
    /// unknown until the response resolves it.
    @discardableResult
    public func enter(_ options: PoolPolicyEnterOptions) async throws -> StarfishFrame {
        var payloadDict: [String: AnyCodable] = [:]
        if let policy = options.policy { payloadDict["policy"] = AnyCodable(policy) }
        if let role = options.role { payloadDict["role"] = AnyCodable(role.rawValue) }
        if let attributes = options.attributes {
            payloadDict["attributes"] = AnyCodable(attributes.mapValues { $0.value })
        }

        return try await sendEnter(payload: payloadDict, optimisticPool: options.policy)
    }

    /// Sends a `pool/enter` frame and reconciles pool-routing state. `currentPool`
    /// is set optimistically before awaiting so an immediate `matched` event
    /// (dropped by `handleFrame` unless it matches `currentPool`) isn't lost, and
    /// reconciled with the server-reported pool name on success — the payoff for a
    /// default-policy entry, whose pool name is server-assigned.
    private func sendEnter(payload: [String: AnyCodable], optimisticPool: String?) async throws -> StarfishFrame {
        // Entering a pool needs no prior session — matchmaking is how a client is
        // routed *into* a session (spec §7.3, §7.12). This is what lets
        // `join(project:)` enter a policy before any session exists.
        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "pool"),
                resource: "pool",
                method: "enter",
                kind: .request
            ),
            payload: payload
        )

        let previousPool = currentPool
        currentPool = optimisticPool
        do {
            let response = try await connection.sendAndWait(frame)
            if let resolvedPool = response.payloadString("pool") { currentPool = resolvedPool }

            if let members = response.payloadValue("members") as? [[String: Any]] {
                for m in members {
                    if let id = m["id"] as? String {
                        let attrs = (m["attributes"] as? [String: Any])?.mapValues { AnyCodable($0) }
                        membersMap[id] = PoolMember(id: id, attributes: attrs)
                    }
                }
                members$.set(Array(membersMap.values))
            }

            return response
        } catch {
            // Undo the optimistic currentPool (unless a concurrent enter already
            // moved it) so handleFrame stops accepting events for a pool never entered.
            if currentPool == optimisticPool {
                currentPool = previousPool
                if previousPool == nil { clearState() }
            }
            throw error
        }
    }

    /// Leave a matchmaking pool.
    public func leave(pool poolName: String) throws {
        let _ = try session.require()

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "pool"),
                resource: "pool",
                method: "leave",
                kind: .request
            ),
            payload: ["pool": AnyCodable(poolName)]
        )

        try connection.send(frame)

        if currentPool == poolName {
            clearState()
        }
    }

    /// Claim a specific member in the pool (claim/mutual modes).
    public func claim(pool poolName: String, target: String) throws {
        let _ = try session.require()

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "pool"),
                resource: "pool",
                method: "claim",
                kind: .request
            ),
            payload: ["pool": AnyCodable(poolName), "target": AnyCodable(target)]
        )

        try connection.send(frame)
    }

    /// Accept a proposal (propose mode).
    public func accept(pool poolName: String, from: String) throws {
        let _ = try session.require()

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "pool"),
                resource: "pool",
                method: "accept",
                kind: .request
            ),
            payload: ["pool": AnyCodable(poolName), "from": AnyCodable(from)]
        )

        try connection.send(frame)
    }

    /// Reject a proposal (propose mode).
    public func reject(pool poolName: String, from: String) throws {
        let _ = try session.require()

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "pool"),
                resource: "pool",
                method: "reject",
                kind: .request
            ),
            payload: ["pool": AnyCodable(poolName), "from": AnyCodable(from)]
        )

        try connection.send(frame)
    }

    /// Assign groups of members (delegated/matchmaker mode). Returns the server's
    /// confirmation: the accepted groups and the session minted for each (spec §7.8).
    @discardableResult
    public func assign(pool poolName: String, groups: [[String]]) async throws -> PoolAssignedResult {
        let _ = try session.require()

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "pool"),
                resource: "pool",
                method: "assign",
                kind: .request
            ),
            payload: ["pool": AnyCodable(poolName), "groups": AnyCodable(groups)]
        )

        let response = try await connection.sendAndWait(frame)
        return parseAssignedResult(response, fallbackPool: poolName)
    }

    /// Process an incoming pool-related frame.
    func handleFrame(_ frame: StarfishFrame) {
        guard frame.header.resource == "pool" else { return }

        guard let payload = frame.payload,
              let pool = payload["pool"]?.value as? String,
              pool == currentPool else { return }

        switch frame.header.method {
        case "member-joined":
            if let memberDict = payload["member"]?.value as? [String: Any],
               let id = memberDict["id"] as? String {
                let attrs = (memberDict["attributes"] as? [String: Any])?.mapValues { AnyCodable($0) }
                membersMap[id] = PoolMember(id: id, attributes: attrs)
                members$.set(Array(membersMap.values))
            }

        case "member-left":
            if let memberId = payload["memberId"]?.value as? String {
                membersMap.removeValue(forKey: memberId)
                members$.set(Array(membersMap.values))
            }

        case "matched":
            let session = payload["session"]?.value as? String ?? ""
            let peers = parsePeers(payload["peers"]?.value)
            matched$.emit(PoolMatchedEvent(pool: pool, session: session, peers: peers))
            clearState()

        case "proposal":
            let from = payload["from"]?.value as? String ?? ""
            let attrs = (payload["attributes"]?.value as? [String: Any])?.mapValues { AnyCodable($0) }
            proposals$.emit(PoolProposal(pool: pool, from: from, attributes: attrs))

        case "claim-rejected":
            let target = payload["target"]?.value as? String ?? ""
            claimRejected$.emit(PoolClaimRejected(pool: pool, target: target))

        default:
            break
        }
    }

    /// Parses a `pool/assign` response into a typed `PoolAssignedResult` (spec §7.8).
    private func parseAssignedResult(_ frame: StarfishFrame, fallbackPool: String) -> PoolAssignedResult {
        let pool = frame.payloadString("pool") ?? fallbackPool
        let rawGroups = (frame.payloadValue("matched") as? [[String: Any]]) ?? []
        let matched = rawGroups.compactMap { entry -> PoolAssignedGroup? in
            guard let group = entry["group"] as? [String],
                  let session = entry["session"] as? String else { return nil }
            return PoolAssignedGroup(group: group, session: session)
        }
        return PoolAssignedResult(pool: pool, matched: matched)
    }

    func clear() {
        clearState()
    }

    private func clearState() {
        currentPool = nil
        membersMap.removeAll()
        members$.set([])
    }

    private func parsePeers(_ value: Any?) -> [PoolMember] {
        guard let arr = value as? [[String: Any]] else { return [] }
        return arr.compactMap { dict in
            guard let id = dict["id"] as? String else { return nil }
            let attrs = (dict["attributes"] as? [String: Any])?.mapValues { AnyCodable($0) }
            return PoolMember(id: id, attributes: attrs)
        }
    }
}
