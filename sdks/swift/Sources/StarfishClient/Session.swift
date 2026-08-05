import Foundation

/// Manages session lifecycle: join, leave, and client/peer tracking.
final class Session: @unchecked Sendable {
    private let connection: Connection
    private var _session: String?
    private var _clients: [String: ClientInfo] = [:]

    let clients$ = Observable<[ClientInfo]>([])
    let peers$ = Observable<[ClientInfo]>([])

    init(connection: Connection) {
        self.connection = connection
    }

    var current: String? { _session }

    var clientId: String? { connection.clientId }

    func require() throws -> String {
        guard let session = _session else {
            throw StarfishError(code: .noSession, message: "Not in a session. Call join() first.")
        }
        return session
    }

    func join(session: String, options: JoinOptions? = nil) async throws -> StarfishFrame {
        var payload: [String: AnyCodable] = [
            "name": AnyCodable(options?.name ?? connection.clientId ?? "client"),
            "role": AnyCodable(options?.role ?? "default"),
            "meta": AnyCodable(options?.meta?.mapValues { $0.value } ?? [:] as [String: Any]),
        ]
        // Send create only when the caller sets it. An omitted create is
        // not-create server-side (spec §6.2); SDKs MUST NOT default it to true.
        if let create = options?.create {
            payload["create"] = AnyCodable(create)
        }
        // Send instance only when set; the server defaults a missing instance to
        // "default" (spec §6.1).
        if let instance = options?.instance {
            payload["instance"] = AnyCodable(instance)
        }
        // Send snapshot only when the caller opts in; an omitted snapshot means
        // no data snapshot (§6.5, server default "none").
        if let snapshot = options?.snapshot {
            payload["snapshot"] = AnyCodable(["state": snapshot.state.rawValue])
        }
        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "join"),
                resource: "session",
                method: "join",
                kind: .request,
                session: session
            ),
            payload: payload
        )

        let response = try await connection.sendAndWait(frame)
        _session = session

        _clients.removeAll()
        if let clients = response.payloadValue("clients") as? [[String: Any]] {
            for c in clients {
                if let info = Session.clientInfo(from: c) {
                    _clients[info.id] = info
                }
            }
        }
        updateObservables()

        return response
    }

    /// Builds a `ClientInfo` from a client entry in a session payload, including
    /// the peer's current presence when present (§6.5).
    static func clientInfo(from dict: [String: Any]) -> ClientInfo? {
        guard let id = dict["id"] as? String else { return nil }
        return ClientInfo(
            id: id,
            name: dict["name"] as? String,
            role: dict["role"] as? String,
            presence: dict["presence"].map(AnyCodable.init)
        )
    }

    func leave() throws {
        guard let session = _session else { return }

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "leave"),
                resource: "session",
                method: "leave",
                kind: .request,
                session: session
            )
        )

        try connection.send(frame)
        _session = nil
        _clients.removeAll()
        updateObservables()
    }

    func handleFrame(_ frame: StarfishFrame) {
        guard let session = _session, frame.header.session == session else { return }
        guard frame.header.resource == "session" else { return }

        switch frame.header.method {
        case "connected":
            if let clientDict = frame.payloadValue("client") as? [String: Any],
               let info = Session.clientInfo(from: clientDict) {
                _clients[info.id] = info
                updateObservables()
            }
        case "disconnected":
            if let clientId = frame.payloadString("clientId") {
                _clients.removeValue(forKey: clientId)
                updateObservables()
            }
        default:
            break
        }
    }

    private func updateObservables() {
        let all = Array(_clients.values)
        clients$.set(all)
        peers$.set(all.filter { $0.id != clientId })
    }
}
