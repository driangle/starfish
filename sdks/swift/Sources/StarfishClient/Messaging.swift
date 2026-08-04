import Foundation

/// Direct messaging and broadcast within the session (spec §12). Reachable via
/// `StarfishClient.messaging`.
public final class Messaging: @unchecked Sendable {
    private let connection: Connection
    private let session: Session
    private let rtc: RTCManager?

    init(connection: Connection, session: Session, rtc: RTCManager? = nil) {
        self.connection = connection
        self.session = session
        self.rtc = rtc
    }

    /// Send a direct message to a single client.
    public func send(to clientId: String, payload: AnyCodable, options: HeaderOptions? = nil) throws {
        try send(to: .single(clientId), payload: payload, options: options)
    }

    /// Send a direct message to one or more clients.
    public func send(to: FrameTarget, payload: AnyCodable, options: HeaderOptions? = nil) throws {
        let sessionName = try session.require()

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "send"),
                resource: "message",
                method: "send",
                kind: .request,
                session: sessionName,
                to: to,
                delivery: options?.delivery,
                priority: options?.priority,
                ttl: options?.ttl,
                execAt: options?.execAt,
                meta: options?.meta
            ),
            payload: payloadObject(payload)
        )

        try routeFrame(frame, delivery: options?.delivery, connection: connection, rtc: rtc, topicPeers: { _ in [] })
    }

    /// Broadcast a message to all clients in the session.
    public func broadcast(payload: AnyCodable, options: HeaderOptions? = nil) throws {
        let sessionName = try session.require()

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "bcast"),
                resource: "session",
                method: "broadcast",
                kind: .request,
                session: sessionName,
                delivery: options?.delivery,
                priority: options?.priority,
                ttl: options?.ttl,
                execAt: options?.execAt,
                meta: options?.meta
            ),
            payload: payloadObject(payload)
        )

        try connection.send(frame)
    }
}
