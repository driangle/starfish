import Foundation

/// Registers publisher interest in a media topic (spec §17.2) so the server
/// delivers the `topic/peers` subscriber map to a publisher without it
/// subscribing to — and thereby receiving — its own topic. Interest is registered
/// on the first publication for a topic and withdrawn when the last one stops.
/// Mirrors the Go SDK's topicRegistrar.
final class MediaTopicRegistrar: @unchecked Sendable {
    private let idGen: FrameIDGenerator
    private let session: @Sendable () -> String?
    private let sendFrame: @Sendable (StarfishFrame) throws -> Void

    /// Active publication count per topic; a topic is registered while its count
    /// is > 0. Guarded by the owning publisher's lock.
    private var counts: [String: Int] = [:]

    init(
        idGen: FrameIDGenerator,
        session: @escaping @Sendable () -> String?,
        sendFrame: @escaping @Sendable (StarfishFrame) throws -> Void
    ) {
        self.idGen = idGen
        self.session = session
        self.sendFrame = sendFrame
    }

    /// Notes a new publication on `topic`, registering interest on the first.
    func add(_ topic: String) {
        let count = counts[topic] ?? 0
        counts[topic] = count + 1
        if count == 0 { send(method: "register", topic: topic) }
    }

    /// Notes a publication on `topic` stopping. Returns true when the last one is
    /// gone (interest withdrawn), so the caller can drop cached state.
    @discardableResult
    func remove(_ topic: String) -> Bool {
        let count = counts[topic] ?? 0
        if count > 1 {
            counts[topic] = count - 1
            return false
        }
        counts.removeValue(forKey: topic)
        if count == 1 {
            send(method: "unregister", topic: topic)
            return true
        }
        return false
    }

    private func send(method: String, topic: String) {
        guard let sessionName = session() else { return }
        let frame = StarfishFrame(
            header: StarfishHeader(
                version: 1,
                id: idGen.nextId(prefix: "reg"),
                resource: "topic",
                method: method,
                kind: .request,
                session: sessionName,
                topic: topic
            )
        )
        // Fire-and-forget: registration is best-effort control-plane signaling.
        try? sendFrame(frame)
    }
}
