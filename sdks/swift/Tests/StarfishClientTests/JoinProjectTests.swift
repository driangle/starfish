import XCTest
@testable import StarfishClient

final class JoinProjectTests: XCTestCase {

    private func makeClient() -> (StarfishClient, MockWebSocketTransport) {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            reconnect: ReconnectOptions(enabled: false),
            webSocketFactory: { _ in mock }
        )
        return (StarfishClient(options: options), mock)
    }

    /// Polls the mock's sent frames until one matches `predicate` or `timeout`.
    private func waitForSent(
        _ mock: MockWebSocketTransport,
        where predicate: @escaping (StarfishFrame) -> Bool,
        timeout: TimeInterval = 2.0
    ) async -> StarfishFrame? {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if let frame = mock.sentFrames.first(where: predicate) { return frame }
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
        return nil
    }

    /// Drives the server side of a `join(project:)`: respond to `pool/enter`, emit
    /// `pool/matched`, then respond to `session/join`.
    private func driveMatch(_ mock: MockWebSocketTransport, pool: String, session: String) {
        Task {
            if let enter = await waitForSent(mock, where: { $0.header.resource == "pool" && $0.header.method == "enter" }) {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "pool_resp", resource: "pool", method: "entered", kind: .response,
                        replyTo: enter.header.id
                    ),
                    payload: ["pool": AnyCodable(pool)]
                ))
                try? await Task.sleep(nanoseconds: 30_000_000)
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(id: "evt_match", resource: "pool", method: "matched", kind: .event),
                    payload: ["pool": AnyCodable(pool), "session": AnyCodable(session)]
                ))
            }
            if let join = await waitForSent(mock, where: { $0.header.resource == "session" && $0.header.method == "join" }) {
                mock.injectFrame(StarfishFrame(
                    header: StarfishHeader(
                        id: "join_resp", resource: "session", method: "joined", kind: .response,
                        session: session, replyTo: join.header.id
                    ),
                    payload: ["clients": AnyCodable([["id": "me", "name": "me"]] as [[String: Any]])]
                ))
            }
        }
    }

    func testJoinProjectConnectsMatchesAndJoins() async throws {
        let (client, mock) = makeClient()
        driveMatch(mock, pool: "duos", session: "dt-1")

        let response = try await client.join(project: "studio-42", policy: "duos", attributes: ["language": "en"])

        XCTAssertEqual(response.header.method, "joined")
        XCTAssertEqual(response.header.session, "dt-1")
        XCTAssertEqual(client.project, "studio-42")

        // The handshake declared the Project.
        let hello = mock.sentFrames.first { $0.header.method == "hello" }
        XCTAssertEqual(hello?.payloadString("project"), "studio-42")

        // The pool entry referenced the named policy and carried attributes.
        let enter = mock.sentFrames.first { $0.header.resource == "pool" && $0.header.method == "enter" }
        XCTAssertEqual(enter?.payloadString("policy"), "duos")
        let attrs = enter?.payloadValue("attributes") as? [String: Any]
        XCTAssertEqual(attrs?["language"] as? String, "en")

        // The client joined the server-minted session.
        let join = mock.sentFrames.first { $0.header.resource == "session" && $0.header.method == "join" }
        XCTAssertEqual(join?.header.session, "dt-1")
    }

    func testPolicylessJoinOmitsPolicy() async throws {
        let (client, mock) = makeClient()
        driveMatch(mock, pool: "server-assigned", session: "dt-2")

        _ = try await client.join(project: "studio-42")

        // A policy-less join uses the Project's default policy: no policy field.
        let enter = mock.sentFrames.first { $0.header.resource == "pool" && $0.header.method == "enter" }
        XCTAssertNotNil(enter)
        XCTAssertNil(enter?.payloadString("policy"))
    }
}
