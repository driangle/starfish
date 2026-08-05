import XCTest
@testable import StarfishClient

final class StateModuleTests: XCTestCase {

    func testHandleStateChanged() async throws {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            webSocketFactory: { _ in mock }
        )
        let conn = Connection(options: options)
        let session = Session(connection: conn)
        let state = StateModule(connection: conn, session: session)

        let received = Collected<StateResult>()
        let unsub = state.changed$.subscribe { received.append($0) }

        state.handleFrame(StarfishFrame(
            header: StarfishHeader(
                id: "dc_1", resource: "state", method: "changed", kind: .event
            ),
            payload: [
                "key": AnyCodable("score"),
                "scope": AnyCodable("session"),
                "value": AnyCodable(100),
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
        let state = StateModule(connection: conn, session: session)

        let received = Collected<StateResult>()
        let unsub = state.key$("score").subscribe { received.append($0) }

        // This should NOT be received (different key)
        state.handleFrame(StarfishFrame(
            header: StarfishHeader(id: "dc_1", resource: "state", method: "changed", kind: .event),
            payload: [
                "key": AnyCodable("other"),
                "scope": AnyCodable("session"),
                "value": AnyCodable(0),
                "version": AnyCodable(1),
            ]
        ))

        // This should be received
        state.handleFrame(StarfishFrame(
            header: StarfishHeader(id: "dc_2", resource: "state", method: "changed", kind: .event),
            payload: [
                "key": AnyCodable("score"),
                "scope": AnyCodable("session"),
                "value": AnyCodable(42),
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
        let (mock, state) = try await makeJoinedState()
        try await subscribe(state, on: mock, StateSubscribeOptions(keys: ["score"]))

        let received = Collected<StateResult>()
        let unsub = state.changed$.subscribe { received.append($0) }
        defer { unsub() }

        emitChange(state, key: "score", version: 1)
        emitChange(state, key: "other", version: 1)
        try await Task.sleep(nanoseconds: 100_000_000)

        // Only the subscribed key is delivered; the firehose is off.
        XCTAssertEqual(received.values.map(\.key), ["score"])
    }

    func testSubscribePrefixFiltersChanges() async throws {
        let (mock, state) = try await makeJoinedState()
        try await subscribe(state, on: mock, StateSubscribeOptions(prefixes: ["sketch/"]))

        let received = Collected<StateResult>()
        let unsub = state.changed$.subscribe { received.append($0) }
        defer { unsub() }

        emitChange(state, key: "sketch/1", version: 1)      // prefix match
        emitChange(state, key: "sketch/a/deep", version: 1) // prefix match (no delimiter convention)
        emitChange(state, key: "sketchbook", version: 1)    // NOT a match: no "sketch/" prefix
        emitChange(state, key: "score", version: 1)         // no match
        try await Task.sleep(nanoseconds: 100_000_000)

        XCTAssertEqual(received.values.map(\.key), ["sketch/1", "sketch/a/deep"])
    }

    func testUnsubscribeSpecificKeyStopsDelivery() async throws {
        let (mock, state) = try await makeJoinedState()
        try await subscribe(state, on: mock, StateSubscribeOptions(keys: ["score", "health"]))
        try state.unsubscribe(StateSubscribeOptions(keys: ["score"]))

        let received = Collected<StateResult>()
        let unsub = state.changed$.subscribe { received.append($0) }
        defer { unsub() }

        emitChange(state, key: "score", version: 2)  // removed
        emitChange(state, key: "health", version: 2) // still subscribed
        try await Task.sleep(nanoseconds: 100_000_000)

        XCTAssertEqual(received.values.map(\.key), ["health"])
    }

    func testUnsubscribeAllRestoresFirehose() async throws {
        let (mock, state) = try await makeJoinedState()
        try await subscribe(state, on: mock, StateSubscribeOptions(keys: ["score"]))
        try state.unsubscribe() // clears everything

        let received = Collected<StateResult>()
        let unsub = state.changed$.subscribe { received.append($0) }
        defer { unsub() }

        // With no subscriptions the firehose is back: any key is delivered.
        emitChange(state, key: "anything", version: 1)
        try await Task.sleep(nanoseconds: 100_000_000)

        XCTAssertEqual(received.values.map(\.key), ["anything"])
    }

    func testSelfScopeAlwaysDelivered() async throws {
        let (mock, state) = try await makeJoinedState()
        try await subscribe(state, on: mock, StateSubscribeOptions(keys: ["score"]))

        let received = Collected<StateResult>()
        let unsub = state.changed$.subscribe { received.append($0) }
        defer { unsub() }

        // A self-scoped change to an unsubscribed key is always delivered (§12.4):
        // self values are private and never filtered by a session subscription.
        emitChange(state, key: "private", scope: "self", version: 1)
        try await Task.sleep(nanoseconds: 100_000_000)

        XCTAssertEqual(received.values.map(\.key), ["private"])
    }

    func testSubscribeRequiresKeyOrPrefix() async throws {
        let (_, state) = try await makeJoinedState()
        do {
            try await state.subscribe(StateSubscribeOptions())
            XCTFail("expected subscribe with no keys/prefixes to throw")
        } catch let error as StarfishError {
            XCTAssertEqual(error.code, .validationError)
        }
    }

    func testResubscribeSendsFullSet() async throws {
        let (mock, state) = try await makeJoinedState()
        try await subscribe(state, on: mock, StateSubscribeOptions(keys: ["score"], prefixes: ["sketch/"]))

        // Simulate a reconnect: the connection is live, so resubscribe should
        // replay the union of the current set as a single state/subscribe.
        mock.reset()
        state.resubscribe()
        try await Task.sleep(nanoseconds: 100_000_000)

        let frame = try XCTUnwrap(mock.sentFrames.first {
            $0.header.resource == "state" && $0.header.method == "subscribe"
        })
        XCTAssertEqual(frame.header.kind, .request)
        XCTAssertEqual(frame.payloadString("scope"), "session")
        let keys = try XCTUnwrap(frame.payloadValue("keys") as? [String])
        let prefixes = try XCTUnwrap(frame.payloadValue("prefixes") as? [String])
        XCTAssertEqual(keys, ["score"])
        XCTAssertEqual(prefixes, ["sketch/"])
    }

    // MARK: - Helpers

    /// Connects, joins a session, and returns the live mock + state module so
    /// `subscribe`/`unsubscribe` round-trips run against a real connection.
    private func makeJoinedState() async throws -> (MockWebSocketTransport, StateModule) {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            reconnect: ReconnectOptions(enabled: false),
            webSocketFactory: { _ in mock }
        )
        let conn = Connection(options: options)
        try await conn.connect()
        let session = Session(connection: conn)
        let state = StateModule(connection: conn, session: session)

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
        return (mock, state)
    }

    /// Performs a `state/subscribe`, auto-injecting the ok response through `mock`
    /// so the awaiting call completes.
    private func subscribe(
        _ state: StateModule,
        on mock: MockWebSocketTransport,
        _ options: StateSubscribeOptions
    ) async throws {
        let responder = Task {
            try? await Task.sleep(nanoseconds: 50_000_000)
            if let sub = mock.sentFrames.first(where: {
                $0.header.resource == "state" && $0.header.method == "subscribe"
            }) {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "sub_resp", resource: "state", method: "subscribe", kind: .response,
                        replyTo: sub.header.id
                    ),
                    payload: ["status": AnyCodable("ok")]
                ))
            }
        }
        try await state.subscribe(options)
        _ = await responder.value
    }

    private func emitChange(_ state: StateModule, key: String, scope: String = "session", version: Int) {
        state.handleFrame(StarfishFrame(
            header: StarfishHeader(id: "dc_\(key)", resource: "state", method: "changed", kind: .event),
            payload: [
                "key": AnyCodable(key),
                "scope": AnyCodable(scope),
                "value": AnyCodable(version),
                "version": AnyCodable(version),
            ]
        ))
    }
}
