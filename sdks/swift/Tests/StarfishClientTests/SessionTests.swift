import XCTest
@testable import StarfishClient

final class SessionTests: XCTestCase {

    func makeConnectedSetup() async throws -> (Connection, MockWebSocketTransport, Session) {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            reconnect: ReconnectOptions(enabled: false),
            webSocketFactory: { _ in mock }
        )
        let conn = Connection(options: options)
        try await conn.connect()
        let session = Session(connection: conn)
        return (conn, mock, session)
    }

    func testJoinSetsSession() async throws {
        let (_, mock, session) = try await makeConnectedSetup()

        // Auto-respond to join
        Task {
            try? await Task.sleep(nanoseconds: 50_000_000)
            let joinFrame = mock.sentFrames.first { $0.header.resource == "session" && $0.header.method == "join" }
            if let id = joinFrame?.header.id {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "resp",
                        resource: "session",
                        method: "joined",
                        kind: .response,
                        session: "test-room",
                        replyTo: id
                    ),
                    payload: ["clients": AnyCodable([
                        ["id": "test-client-id", "name": "me"],
                        ["id": "peer-1", "name": "peer"],
                    ] as [[String: Any]])]
                ))
            }
        }

        _ = try await session.join(session: "test-room")
        XCTAssertEqual(session.current, "test-room")
        XCTAssertEqual(session.clients$.value.count, 2)
        XCTAssertEqual(session.peers$.value.count, 1)
    }

    func testJoinIncludesInstanceWhenSet() async throws {
        let (_, mock, session) = try await makeConnectedSetup()

        Task {
            try? await Task.sleep(nanoseconds: 50_000_000)
            let joinFrame = mock.sentFrames.first { $0.header.resource == "session" && $0.header.method == "join" }
            if let id = joinFrame?.header.id {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "resp", resource: "session", method: "joined", kind: .response,
                        session: "show", replyTo: id
                    ),
                    payload: ["clients": AnyCodable([] as [[String: Any]])]
                ))
            }
        }

        _ = try await session.join(session: "show", options: JoinOptions(instance: "2026-07-27-evening"))

        let joinFrame = mock.sentFrames.first { $0.header.method == "join" }
        XCTAssertEqual(joinFrame?.payloadString("instance"), "2026-07-27-evening")
    }

    func testJoinOmitsInstanceWhenUnset() async throws {
        let (_, mock, session) = try await makeConnectedSetup()

        Task {
            try? await Task.sleep(nanoseconds: 50_000_000)
            let joinFrame = mock.sentFrames.first { $0.header.resource == "session" && $0.header.method == "join" }
            if let id = joinFrame?.header.id {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "resp", resource: "session", method: "joined", kind: .response,
                        session: "room-1", replyTo: id
                    ),
                    payload: ["clients": AnyCodable([] as [[String: Any]])]
                ))
            }
        }

        _ = try await session.join(session: "room-1")

        let joinFrame = mock.sentFrames.first { $0.header.method == "join" }
        XCTAssertNil(joinFrame?.payloadString("instance"))
    }

    func testJoinOmitsCreateWhenUnset() async throws {
        // A bare join omits create (spec §6.2): the server treats a missing
        // create as false, so join is join-only unless the caller opts in.
        let (_, mock, session) = try await makeConnectedSetup()

        Task {
            try? await Task.sleep(nanoseconds: 50_000_000)
            let joinFrame = mock.sentFrames.first { $0.header.resource == "session" && $0.header.method == "join" }
            if let id = joinFrame?.header.id {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "resp", resource: "session", method: "joined", kind: .response,
                        session: "room-1", replyTo: id
                    ),
                    payload: ["clients": AnyCodable([] as [[String: Any]])]
                ))
            }
        }

        _ = try await session.join(session: "room-1")

        let joinFrame = mock.sentFrames.first { $0.header.method == "join" }
        XCTAssertNil(joinFrame?.payloadValue("create"))
    }

    func testJoinSendsCreateWhenSet() async throws {
        let (_, mock, session) = try await makeConnectedSetup()

        Task {
            try? await Task.sleep(nanoseconds: 50_000_000)
            let joinFrame = mock.sentFrames.first { $0.header.resource == "session" && $0.header.method == "join" }
            if let id = joinFrame?.header.id {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "resp", resource: "session", method: "joined", kind: .response,
                        session: "room-1", replyTo: id
                    ),
                    payload: ["clients": AnyCodable([] as [[String: Any]])]
                ))
            }
        }

        _ = try await session.join(session: "room-1", options: JoinOptions(create: true))

        let joinFrame = mock.sentFrames.first { $0.header.method == "join" }
        XCTAssertEqual(joinFrame?.payloadValue("create") as? Bool, true)
    }

    func testRequireThrowsWithoutSession() {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            webSocketFactory: { _ in mock }
        )
        let conn = Connection(options: options)
        let session = Session(connection: conn)

        XCTAssertThrowsError(try session.require()) { error in
            let starfishError = error as! StarfishError
            XCTAssertEqual(starfishError.code, .noSession)
        }
    }

    func testHandleClientConnected() async throws {
        let (_, mock, session) = try await makeConnectedSetup()

        // Join first
        Task {
            try? await Task.sleep(nanoseconds: 50_000_000)
            let joinFrame = mock.sentFrames.first { $0.header.resource == "session" && $0.header.method == "join" }
            if let id = joinFrame?.header.id {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "resp",
                        resource: "session",
                        method: "joined",
                        kind: .response,
                        session: "room",
                        replyTo: id
                    ),
                    payload: ["clients": AnyCodable([["id": "test-client-id", "name": "me"]] as [[String: Any]])]
                ))
            }
        }
        _ = try await session.join(session: "room")

        // Simulate client connected event
        session.handleFrame(StarfishFrame(
            header: StarfishHeader(
                id: "notify_1",
                resource: "session",
                method: "connected",
                kind: .event,
                session: "room"
            ),
            payload: ["client": AnyCodable(["id": "new-peer", "name": "newcomer"] as [String: Any])]
        ))

        XCTAssertEqual(session.clients$.value.count, 2)
    }

    func testHandleClientDisconnected() async throws {
        let (_, mock, session) = try await makeConnectedSetup()

        Task {
            try? await Task.sleep(nanoseconds: 50_000_000)
            let joinFrame = mock.sentFrames.first { $0.header.resource == "session" && $0.header.method == "join" }
            if let id = joinFrame?.header.id {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "resp",
                        resource: "session",
                        method: "joined",
                        kind: .response,
                        session: "room",
                        replyTo: id
                    ),
                    payload: ["clients": AnyCodable([
                        ["id": "test-client-id", "name": "me"],
                        ["id": "peer-1", "name": "peer"],
                    ] as [[String: Any]])]
                ))
            }
        }
        _ = try await session.join(session: "room")
        XCTAssertEqual(session.clients$.value.count, 2)

        session.handleFrame(StarfishFrame(
            header: StarfishHeader(
                id: "notify_2",
                resource: "session",
                method: "disconnected",
                kind: .event,
                session: "room"
            ),
            payload: ["clientId": AnyCodable("peer-1")]
        ))

        XCTAssertEqual(session.clients$.value.count, 1)
    }

    func testJoinIncludesSnapshotWhenSet() async throws {
        let (_, mock, session) = try await makeConnectedSetup()

        Task {
            try? await Task.sleep(nanoseconds: 50_000_000)
            let joinFrame = mock.sentFrames.first { $0.header.resource == "session" && $0.header.method == "join" }
            if let id = joinFrame?.header.id {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "resp", resource: "session", method: "joined", kind: .response,
                        session: "show", replyTo: id
                    ),
                    payload: ["clients": AnyCodable([] as [[String: Any]])]
                ))
            }
        }

        _ = try await session.join(session: "show", options: JoinOptions(snapshot: SnapshotOptions(state: .values)))

        let joinFrame = mock.sentFrames.first { $0.header.method == "join" }
        let snapshot = joinFrame?.payloadValue("snapshot") as? [String: Any]
        XCTAssertEqual(snapshot?["state"] as? String, "values")
    }

    func testJoinOmitsSnapshotWhenUnset() async throws {
        let (_, mock, session) = try await makeConnectedSetup()

        Task {
            try? await Task.sleep(nanoseconds: 50_000_000)
            let joinFrame = mock.sentFrames.first { $0.header.resource == "session" && $0.header.method == "join" }
            if let id = joinFrame?.header.id {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "resp", resource: "session", method: "joined", kind: .response,
                        session: "room-1", replyTo: id
                    ),
                    payload: ["clients": AnyCodable([] as [[String: Any]])]
                ))
            }
        }

        _ = try await session.join(session: "room-1")

        let joinFrame = mock.sentFrames.first { $0.header.method == "join" }
        XCTAssertNil(joinFrame?.payloadValue("snapshot"))
    }

    func testJoinSurfacesPeerPresenceOnClientList() async throws {
        let (_, mock, session) = try await makeConnectedSetup()

        Task {
            try? await Task.sleep(nanoseconds: 50_000_000)
            let joinFrame = mock.sentFrames.first { $0.header.resource == "session" && $0.header.method == "join" }
            if let id = joinFrame?.header.id {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "resp", resource: "session", method: "joined", kind: .response,
                        session: "room-1", replyTo: id
                    ),
                    payload: ["clients": AnyCodable([
                        ["id": "test-client-id", "name": "me"],
                        ["id": "camera", "role": "sensor", "presence": ["x": 0.4, "y": 0.8]],
                    ] as [[String: Any]])]
                ))
            }
        }

        _ = try await session.join(session: "room-1")

        let camera = session.clients$.value.first { $0.id == "camera" }
        XCTAssertEqual(camera?.presence?.dictValue?["x"]?.doubleValue, 0.4)
        XCTAssertEqual(camera?.presence?.dictValue?["y"]?.doubleValue, 0.8)
    }

    func testJoinSnapshotParsesStateEntries() {
        // The joinSnapshot accessor parses the response's typed shared-state
        // snapshot (§6.5).
        let frame = StarfishFrame(
            header: StarfishHeader(id: "r", resource: "session", method: "joined", kind: .response),
            payload: ["snapshot": AnyCodable([
                "state": [
                    ["key": "score", "version": 3, "value": ["home": 1]],
                    ["key": "scene", "version": 1],
                ],
            ] as [String: Any])]
        )

        let snapshot = frame.joinSnapshot
        XCTAssertNotNil(snapshot)
        XCTAssertEqual(snapshot?.state.count, 2)
        XCTAssertEqual(snapshot?.state.first?.key, "score")
        XCTAssertEqual(snapshot?.state.first?.version, 3)
        XCTAssertEqual(snapshot?.state.first?.value?.dictValue?["home"]?.intValue, 1)
        // A manifest-style entry (no value) leaves value nil for explicit fetch.
        XCTAssertNil(snapshot?.state.last?.value)
    }

    func testJoinSnapshotNilWhenAbsent() {
        let frame = StarfishFrame(
            header: StarfishHeader(id: "r", resource: "session", method: "joined", kind: .response),
            payload: ["clients": AnyCodable([] as [[String: Any]])]
        )
        XCTAssertNil(frame.joinSnapshot)
    }
}
