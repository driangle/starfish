import XCTest
@testable import StarfishClient

final class PresenceTests: XCTestCase {

    func testHandlePresenceUpdated() async throws {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            reconnect: ReconnectOptions(enabled: false),
            webSocketFactory: { _ in mock }
        )
        let conn = Connection(options: options)
        let session = Session(connection: conn)
        let presence = Presence(connection: conn, session: session)

        presence.handleFrame(StarfishFrame(
            header: StarfishHeader(
                id: "pres_1", resource: "presence", method: "updated", kind: .event,
                from: "peer-1"
            ),
            payload: ["status": AnyCodable("online")]
        ))

        let presenceMap = presence.presence$.value
        XCTAssertEqual(presenceMap["peer-1"], AnyCodable(["status": "online"]))
    }

    func testClearResetsPresence() async throws {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            webSocketFactory: { _ in mock }
        )
        let conn = Connection(options: options)
        let session = Session(connection: conn)
        let presence = Presence(connection: conn, session: session)

        presence.handleFrame(StarfishFrame(
            header: StarfishHeader(
                id: "pres_1", resource: "presence", method: "updated", kind: .event,
                from: "peer-1"
            ),
            payload: ["status": AnyCodable("online")]
        ))
        XCTAssertFalse(presence.presence$.value.isEmpty)

        presence.clear()
        XCTAssertTrue(presence.presence$.value.isEmpty)
    }

    func testSeedPopulatesPresenceFromJoin() async throws {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            reconnect: ReconnectOptions(enabled: false),
            webSocketFactory: { _ in mock }
        )
        let conn = Connection(options: options)
        try await conn.connect()  // assigns clientId "test-client-id"
        let session = Session(connection: conn)
        let presence = Presence(connection: conn, session: session)

        presence.seed([
            ClientInfo(id: "test-client-id", presence: AnyCodable(["x": 0.1])),
            ClientInfo(id: "camera", presence: AnyCodable(["x": 0.4, "y": 0.8])),
            ClientInfo(id: "lonely"),
        ])

        // Self is skipped (presence tracks peers); a peer without presence is omitted.
        let map = presence.presence$.value
        XCTAssertEqual(map.count, 1)
        XCTAssertEqual(map["camera"], AnyCodable(["x": 0.4, "y": 0.8]))
        XCTAssertNil(map["test-client-id"])
        XCTAssertNil(map["lonely"])
    }

    func testSeedLeavesPresenceUntouchedWithoutPeerPresence() async throws {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            reconnect: ReconnectOptions(enabled: false),
            webSocketFactory: { _ in mock }
        )
        let conn = Connection(options: options)
        try await conn.connect()
        let session = Session(connection: conn)
        let presence = Presence(connection: conn, session: session)

        presence.seed([ClientInfo(id: "camera")])

        XCTAssertTrue(presence.presence$.value.isEmpty)
    }
}
