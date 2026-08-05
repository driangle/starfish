import XCTest

import StarfishClient

final class StateIntegrationTests: XCTestCase {
    func testSetAndGet() async throws {
        let url = try Integration.serverURL()
        let client = Integration.makeClient(url: url, name: "state-test")
        _ = try await client.connect()
        defer { client.disconnect() }
        _ = try await client.join(session: Integration.uniqueSession("state"), options: JoinOptions(create: true))

        let saved = try await client.state.set(SetOptions(
            key: "score",
            scope: .session,
            op: .replace,
            value: AnyCodable(42)
        ))
        XCTAssertGreaterThanOrEqual(saved.version, 1, "expected a version >= 1 after set")

        let got = try await client.state.get(key: "score", scope: .session)
        XCTAssertEqual(got.value?.value as? Int, 42)
    }

    /// A subscriber that registers a per-key subscription (§12.4) receives
    /// `state/changed` only for matching keys — the firehose is narrowed once a
    /// subscription is active.
    func testPerKeySubscriptionFiltersChanges() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("state-sub")
        let project = Integration.uniqueProject("state-sub")

        let writer = Integration.makeClient(url: url, name: "writer", project: project)
        let subscriber = Integration.makeClient(url: url, name: "subscriber", project: project)
        _ = try await writer.connect()
        _ = try await subscriber.connect()
        defer { writer.disconnect(); subscriber.disconnect() }

        _ = try await writer.join(session: session, options: JoinOptions(create: true))
        _ = try await subscriber.join(session: session, options: JoinOptions(create: true))

        // Narrow the subscriber to the "score" key only.
        try await subscriber.state.subscribe(StateSubscribeOptions(keys: ["score"]))

        // A change to the subscribed key is delivered.
        let watched = firstEvent(subscriber.state.changes)
        _ = try await writer.state.set(SetOptions(key: "score", scope: .session, op: .replace, value: AnyCodable(42)))
        let hit = await watched.value()
        XCTAssertEqual(hit?.key, "score")
        XCTAssertEqual(hit?.value?.value as? Int, 42)

        // A change to an unsubscribed key is filtered out.
        let unwatched = firstEvent(subscriber.state.changes)
        _ = try await writer.state.set(SetOptions(key: "other", scope: .session, op: .replace, value: AnyCodable(7)))
        let miss = await unwatched.value(timeout: SHORT_TIMEOUT)
        XCTAssertNil(miss, "an unsubscribed key must not reach the subscriber")
    }
}
