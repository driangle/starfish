import XCTest

import StarfishClient

final class DataIntegrationTests: XCTestCase {
    func testSaveAndGet() async throws {
        let url = try Integration.serverURL()
        let client = Integration.makeClient(url: url, name: "data-test")
        _ = try await client.connect()
        defer { client.disconnect() }
        _ = try await client.join(session: Integration.uniqueSession("data"), options: JoinOptions(create: true))

        let saved = try await client.data.save(SaveOptions(
            key: "score",
            scope: .session,
            op: .replace,
            data: AnyCodable(42)
        ))
        XCTAssertGreaterThanOrEqual(saved.version, 1, "expected a version >= 1 after save")

        let got = try await client.data.get(key: "score", scope: .session)
        XCTAssertEqual(got.data?.value as? Int, 42)
    }

    /// A subscriber that registers a per-key subscription (§12.4) receives
    /// `data/changed` only for matching keys — the firehose is narrowed once a
    /// subscription is active.
    func testPerKeySubscriptionFiltersChanges() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("data-sub")
        let project = Integration.uniqueProject("data-sub")

        let writer = Integration.makeClient(url: url, name: "writer", project: project)
        let subscriber = Integration.makeClient(url: url, name: "subscriber", project: project)
        _ = try await writer.connect()
        _ = try await subscriber.connect()
        defer { writer.disconnect(); subscriber.disconnect() }

        _ = try await writer.join(session: session, options: JoinOptions(create: true))
        _ = try await subscriber.join(session: session, options: JoinOptions(create: true))

        // Narrow the subscriber to the "score" key only.
        try await subscriber.data.subscribe(DataSubscribeOptions(keys: ["score"]))

        // A change to the subscribed key is delivered.
        let watched = firstEvent(subscriber.data.changes)
        _ = try await writer.data.save(SaveOptions(key: "score", scope: .session, op: .replace, data: AnyCodable(42)))
        let hit = await watched.value()
        XCTAssertEqual(hit?.key, "score")
        XCTAssertEqual(hit?.data?.value as? Int, 42)

        // A change to an unsubscribed key is filtered out.
        let unwatched = firstEvent(subscriber.data.changes)
        _ = try await writer.data.save(SaveOptions(key: "other", scope: .session, op: .replace, data: AnyCodable(7)))
        let miss = await unwatched.value(timeout: SHORT_TIMEOUT)
        XCTAssertNil(miss, "an unsubscribed key must not reach the subscriber")
    }
}
