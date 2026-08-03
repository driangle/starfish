import XCTest
@testable import StarfishClient

final class DataModuleTests: XCTestCase {

    func testHandleDataChanged() async throws {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            webSocketFactory: { _ in mock }
        )
        let conn = Connection(options: options)
        let session = Session(connection: conn)
        let data = DataModule(connection: conn, session: session)

        let received = Collected<DataResult>()
        let unsub = data.changed$.subscribe { received.append($0) }

        data.handleFrame(StarfishFrame(
            header: StarfishHeader(
                id: "dc_1", resource: "data", method: "changed", kind: .event
            ),
            payload: [
                "key": AnyCodable("score"),
                "scope": AnyCodable("session"),
                "data": AnyCodable(100),
                "version": AnyCodable(1),
            ]
        ))

        try await Task.sleep(nanoseconds: 100_000_000)

        XCTAssertEqual(received.count, 1)
        XCTAssertEqual(received.first?.key, "score")
        XCTAssertEqual(received.first?.version, 1)
        unsub()
    }

    func testKeyStream() async throws {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            webSocketFactory: { _ in mock }
        )
        let conn = Connection(options: options)
        let session = Session(connection: conn)
        let data = DataModule(connection: conn, session: session)

        let received = Collected<DataResult>()
        let unsub = data.key$("score").subscribe { received.append($0) }

        // This should NOT be received (different key)
        data.handleFrame(StarfishFrame(
            header: StarfishHeader(id: "dc_1", resource: "data", method: "changed", kind: .event),
            payload: [
                "key": AnyCodable("other"),
                "scope": AnyCodable("session"),
                "data": AnyCodable(0),
                "version": AnyCodable(1),
            ]
        ))

        // This should be received
        data.handleFrame(StarfishFrame(
            header: StarfishHeader(id: "dc_2", resource: "data", method: "changed", kind: .event),
            payload: [
                "key": AnyCodable("score"),
                "scope": AnyCodable("session"),
                "data": AnyCodable(42),
                "version": AnyCodable(2),
            ]
        ))

        try await Task.sleep(nanoseconds: 100_000_000)

        XCTAssertEqual(received.count, 1)
        XCTAssertEqual(received.first?.key, "score")
        unsub()
    }

    // MARK: - Per-key subscription (§12.4)

    func testSubscribeExactKeyFiltersChanges() async throws {
        let (mock, data) = try await makeJoinedData()
        try await subscribe(data, on: mock, DataSubscribeOptions(keys: ["score"]))

        let received = Collected<DataResult>()
        let unsub = data.changed$.subscribe { received.append($0) }
        defer { unsub() }

        emitChange(data, key: "score", version: 1)
        emitChange(data, key: "other", version: 1)
        try await Task.sleep(nanoseconds: 100_000_000)

        // Only the subscribed key is delivered; the firehose is off.
        XCTAssertEqual(received.values.map(\.key), ["score"])
    }

    func testSubscribePrefixFiltersChanges() async throws {
        let (mock, data) = try await makeJoinedData()
        try await subscribe(data, on: mock, DataSubscribeOptions(prefixes: ["sketch/"]))

        let received = Collected<DataResult>()
        let unsub = data.changed$.subscribe { received.append($0) }
        defer { unsub() }

        emitChange(data, key: "sketch/1", version: 1)      // prefix match
        emitChange(data, key: "sketch/a/deep", version: 1) // prefix match (no delimiter convention)
        emitChange(data, key: "sketchbook", version: 1)    // NOT a match: no "sketch/" prefix
        emitChange(data, key: "score", version: 1)         // no match
        try await Task.sleep(nanoseconds: 100_000_000)

        XCTAssertEqual(received.values.map(\.key), ["sketch/1", "sketch/a/deep"])
    }

    func testUnsubscribeSpecificKeyStopsDelivery() async throws {
        let (mock, data) = try await makeJoinedData()
        try await subscribe(data, on: mock, DataSubscribeOptions(keys: ["score", "health"]))
        try data.unsubscribe(DataSubscribeOptions(keys: ["score"]))

        let received = Collected<DataResult>()
        let unsub = data.changed$.subscribe { received.append($0) }
        defer { unsub() }

        emitChange(data, key: "score", version: 2)  // removed
        emitChange(data, key: "health", version: 2) // still subscribed
        try await Task.sleep(nanoseconds: 100_000_000)

        XCTAssertEqual(received.values.map(\.key), ["health"])
    }

    func testUnsubscribeAllRestoresFirehose() async throws {
        let (mock, data) = try await makeJoinedData()
        try await subscribe(data, on: mock, DataSubscribeOptions(keys: ["score"]))
        try data.unsubscribe() // clears everything

        let received = Collected<DataResult>()
        let unsub = data.changed$.subscribe { received.append($0) }
        defer { unsub() }

        // With no subscriptions the firehose is back: any key is delivered.
        emitChange(data, key: "anything", version: 1)
        try await Task.sleep(nanoseconds: 100_000_000)

        XCTAssertEqual(received.values.map(\.key), ["anything"])
    }

    func testSelfScopeAlwaysDelivered() async throws {
        let (mock, data) = try await makeJoinedData()
        try await subscribe(data, on: mock, DataSubscribeOptions(keys: ["score"]))

        let received = Collected<DataResult>()
        let unsub = data.changed$.subscribe { received.append($0) }
        defer { unsub() }

        // A self-scoped change to an unsubscribed key is always delivered (§12.4):
        // self values are private and never filtered by a session subscription.
        emitChange(data, key: "private", scope: "self", version: 1)
        try await Task.sleep(nanoseconds: 100_000_000)

        XCTAssertEqual(received.values.map(\.key), ["private"])
    }

    func testSubscribeRequiresKeyOrPrefix() async throws {
        let (_, data) = try await makeJoinedData()
        do {
            try await data.subscribe(DataSubscribeOptions())
            XCTFail("expected subscribe with no keys/prefixes to throw")
        } catch let error as StarfishError {
            XCTAssertEqual(error.code, .validationError)
        }
    }

    func testResubscribeSendsFullSet() async throws {
        let (mock, data) = try await makeJoinedData()
        try await subscribe(data, on: mock, DataSubscribeOptions(keys: ["score"], prefixes: ["sketch/"]))

        // Simulate a reconnect: the connection is live, so resubscribe should
        // replay the union of the current set as a single data/subscribe.
        mock.reset()
        data.resubscribe()
        try await Task.sleep(nanoseconds: 100_000_000)

        let frame = try XCTUnwrap(mock.sentFrames.first {
            $0.header.resource == "data" && $0.header.method == "subscribe"
        })
        XCTAssertEqual(frame.header.kind, .request)
        XCTAssertEqual(frame.payloadString("scope"), "session")
        let keys = try XCTUnwrap(frame.payloadValue("keys") as? [String])
        let prefixes = try XCTUnwrap(frame.payloadValue("prefixes") as? [String])
        XCTAssertEqual(keys, ["score"])
        XCTAssertEqual(prefixes, ["sketch/"])
    }

    // MARK: - Helpers

    /// Connects, joins a session, and returns the live mock + data module so
    /// `subscribe`/`unsubscribe` round-trips run against a real connection.
    private func makeJoinedData() async throws -> (MockWebSocketTransport, DataModule) {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            reconnect: ReconnectOptions(enabled: false),
            webSocketFactory: { _ in mock }
        )
        let conn = Connection(options: options)
        try await conn.connect()
        let session = Session(connection: conn)
        let data = DataModule(connection: conn, session: session)

        Task {
            try? await Task.sleep(nanoseconds: 50_000_000)
            let joinFrame = mock.sentFrames.first { $0.header.resource == "session" && $0.header.method == "join" }
            if let id = joinFrame?.header.id {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "resp", resource: "session", method: "joined", kind: .response,
                        session: "room", replyTo: id
                    ),
                    payload: ["clients": AnyCodable([] as [Any])]
                ))
            }
        }
        _ = try await session.join(session: "room")
        return (mock, data)
    }

    /// Performs a `data/subscribe`, auto-injecting the ok response through `mock`
    /// so the awaiting call completes.
    private func subscribe(
        _ data: DataModule,
        on mock: MockWebSocketTransport,
        _ options: DataSubscribeOptions
    ) async throws {
        let responder = Task {
            try? await Task.sleep(nanoseconds: 50_000_000)
            if let sub = mock.sentFrames.first(where: {
                $0.header.resource == "data" && $0.header.method == "subscribe"
            }) {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "sub_resp", resource: "data", method: "subscribe", kind: .response,
                        replyTo: sub.header.id
                    ),
                    payload: ["status": AnyCodable("ok")]
                ))
            }
        }
        try await data.subscribe(options)
        _ = await responder.value
    }

    private func emitChange(_ data: DataModule, key: String, scope: String = "session", version: Int) {
        data.handleFrame(StarfishFrame(
            header: StarfishHeader(id: "dc_\(key)", resource: "data", method: "changed", kind: .event),
            payload: [
                "key": AnyCodable(key),
                "scope": AnyCodable(scope),
                "data": AnyCodable(version),
                "version": AnyCodable(version),
            ]
        ))
    }
}
