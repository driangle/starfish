import Foundation

/// Pub/sub topics scoped to the session (spec §17). Reachable via
/// `StarfishClient.topics`.
public final class Topics: @unchecked Sendable {
    private let connection: Connection
    private let session: Session
    private let rtc: RTCManager?
    private var topicStreams: [String: EventStream<StarfishFrame>] = [:]
    private var subscriptions: Set<String> = []
    private var topicPeers: [String: Set<String>] = [:]

    init(connection: Connection, session: Session, rtc: RTCManager? = nil) {
        self.connection = connection
        self.session = session
        self.rtc = rtc
    }

    /// An AsyncStream of messages published to a specific topic.
    public func messages(forTopic topic: String) -> AsyncStream<StarfishFrame> {
        topic$(topic).stream
    }

    /// Subscribe to a topic. The optional `callback` fires for each message, in
    /// addition to the `messages(forTopic:)` stream.
    @discardableResult
    public func subscribe(topic: String, callback: (@Sendable (StarfishFrame) -> Void)? = nil) async throws -> StarfishFrame {
        try validateTopicName(topic)
        let sessionName = try session.require()

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "sub"),
                resource: "topic",
                method: "subscribe",
                kind: .request,
                session: sessionName,
                topic: topic
            )
        )

        let response = try await connection.sendAndWait(frame)
        subscriptions.insert(topic)

        if let callback = callback {
            topic$(topic).subscribe(callback)
        }

        return response
    }

    /// Unsubscribe from a topic.
    public func unsubscribe(topic: String) throws {
        let sessionName = try session.require()

        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "unsub"),
                resource: "topic",
                method: "unsubscribe",
                kind: .request,
                session: sessionName,
                topic: topic
            )
        )

        try connection.send(frame)
        subscriptions.remove(topic)
        topicPeers.removeValue(forKey: topic)
    }

    /// Publish a message to a topic.
    public func publish(topic: String, payload: AnyCodable, options: PublishOptions? = nil) throws {
        try validateTopicName(topic)
        let sessionName = try session.require()

        let retain = options?.retain ?? false
        let frame = StarfishFrame(
            header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "pub"),
                resource: "topic",
                method: "publish",
                kind: .request,
                session: sessionName,
                topic: topic,
                delivery: options?.delivery,
                priority: options?.priority,
                ttl: options?.ttl,
                execAt: options?.execAt,
                meta: options?.meta,
                retain: retain ? true : nil
            ),
            payload: payloadObject(payload)
        )

        // A retained publish must reach the server so it can cache the value
        // (§8.4); it is always sent over WS regardless of preferTransport.
        if retain {
            try connection.send(frame)
        } else {
            try routeFrame(frame, delivery: options?.delivery, connection: connection, rtc: rtc, topicPeers: getTopicPeers)
        }
    }

    func topic$(_ topic: String) -> EventStream<StarfishFrame> {
        if let existing = topicStreams[topic] {
            return existing
        }
        let stream = EventStream<StarfishFrame>()
        topicStreams[topic] = stream
        return stream
    }

    func getTopicPeers(_ topic: String) -> [String] {
        guard let peers = topicPeers[topic] else { return [] }
        return Array(peers)
    }

    func handleFrame(_ frame: StarfishFrame) {
        guard frame.header.resource == "topic" else { return }

        if frame.header.method == "peers", let topic = frame.header.topic {
            if let subscribers = frame.payloadValue("subscribers") as? [String] {
                topicPeers[topic] = Set(subscribers)
            }
            return
        }

        if frame.header.method == "message", let topic = frame.header.topic {
            if frame.header.delivery?.preferTransport == .rtc && !subscriptions.contains(topic) {
                return
            }
            topicStreams[topic]?.emit(frame)
        }
    }
}
