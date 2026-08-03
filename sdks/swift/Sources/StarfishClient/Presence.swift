import Foundation

/// Manages client presence: setting own presence and observing peers.
public final class Presence: @unchecked Sendable {
    private let connection: Connection
    private let session: Session
    private var presenceMap: [String: AnyCodable] = [:]

    // Internal reactive backing; the public surface exposes AsyncStream views.
    let presence$ = Observable<[String: AnyCodable]>([:])

    /// Current presence for all peers, keyed by client ID (snapshot).
    public var presence: [String: AnyCodable] { presence$.value }

    /// Emits the full presence map on every peer presence update.
    public var presenceUpdates: AsyncStream<[String: AnyCodable]> { presence$.stream }

    init(connection: Connection, session: Session) {
        self.connection = connection
        self.session = session
    }

    public func set(_ payload: AnyCodable) throws {
        let sessionName = try session.require()

        let json = try encodePayload(payload)
        try validatePayloadSize(json, limit: Limits.maxPresenceSize, label: "Presence payload")

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "pres"),
                resource: "presence",
                method: "set",
                kind: .request,
                session: sessionName
            ),
            payload: payloadObject(payload)
        )

        try connection.send(frame)
    }

    /// Seeds peer presence from a join response's client list (§6.5), so the
    /// presence map reflects sync-on-join without waiting for the next
    /// `presence.updated` event. The local client's own entry is skipped —
    /// presence tracks peers; a peer without presence set is left absent.
    func seed(_ clients: [ClientInfo]) {
        let selfId = session.clientId
        var changed = false
        for client in clients {
            guard client.id != selfId, let presence = client.presence else { continue }
            presenceMap[client.id] = presence
            changed = true
        }
        if changed {
            presence$.set(presenceMap)
        }
    }

    func handleFrame(_ frame: StarfishFrame) {
        guard frame.header.resource == "presence" && frame.header.method == "updated" else { return }
        guard let from = frame.header.from else { return }
        // A `presence.updated` event carries the peer's full presence object
        // directly in `payload` (spec §11.2), so store it verbatim.
        presenceMap[from] = AnyCodable(frame.payload?.mapValues { $0.value } ?? [:])
        presence$.set(presenceMap)
    }

    func clear() {
        presenceMap.removeAll()
        presence$.set([:])
    }
}
