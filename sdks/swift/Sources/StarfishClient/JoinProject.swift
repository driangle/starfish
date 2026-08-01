import Foundation

extension StarfishClient {
    /// Join a Project and land in a session in one call (spec §7.12) — the "join a
    /// Project, not a Session" ergonomic. Connects (declaring `project`) if not
    /// already connected, enters the named policy (or the Project's default policy
    /// when `policy` is omitted), waits for the server to match and mint a
    /// session, then joins it. Returns the `session/join` response.
    ///
    /// This realizes auto-style server routing; it awaits a match, so it is meant
    /// for `auto` policies. Interactive policies (claim/mutual/propose/delegated)
    /// should use `enterPool(_:)` plus the explicit claim/assign flow.
    @discardableResult
    public func join(
        project: String,
        policy: String? = nil,
        attributes: [String: AnyCodable]? = nil
    ) async throws -> StarfishFrame {
        if !isConnected {
            try await connect(project: project)
        }

        // Subscribe before entering so an immediate match isn't missed. Accessing
        // `.stream` registers the continuation synchronously, and AsyncStream
        // buffers the event until the awaiting task consumes it.
        let matchedStream = pool.matched$.stream
        let matchTask = Task { () -> PoolMatchedEvent? in
            for await match in matchedStream { return match }
            return nil
        }

        do {
            try await pool.enter(PoolPolicyEnterOptions(policy: policy, attributes: attributes))
        } catch {
            matchTask.cancel()
            throw error
        }

        guard let match = await matchTask.value else {
            throw StarfishError(code: .noSession, message: "Pool matching ended before producing a session")
        }

        return try await join(session: match.session)
    }
}
