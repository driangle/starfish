import XCTest

import StarfishClient

final class SessionIntegrationTests: XCTestCase {
    func testJoinLeave() async throws {
        let url = try Integration.serverURL()
        let client = Integration.makeClient(url: url, name: "swift-test")

        _ = try await client.connect()
        defer { client.disconnect() }

        _ = try await client.join(session: Integration.uniqueSession("session"), options: JoinOptions(create: true))
        XCTAssertNotNil(client.clientId, "expected a client ID after join")

        try client.leave()
    }

    func testPeerAppearsInPeers() async throws {
        let url = try Integration.serverURL()
        let c1 = Integration.makeClient(url: url, name: "first")
        let c2 = Integration.makeClient(url: url, name: "second")

        _ = try await c1.connect()
        defer { c1.disconnect() }
        _ = try await c2.connect()
        defer { c2.disconnect() }

        let session = Integration.uniqueSession("peers")

        // c1 observes its peer set; c2 joining should surface c2 to c1.
        let peers = LatestBox<[ClientInfo]>([])
        let tracker = track(c1.peers, into: peers)
        defer { tracker.cancel() }

        _ = try await c1.join(session: session, options: JoinOptions(create: true))
        _ = try await c2.join(session: session, options: JoinOptions(create: true))

        let c2Id = c2.clientId
        XCTAssertNotNil(c2Id)
        let appeared = await waitUntil { peers.current.contains { $0.id == c2Id } }
        XCTAssertTrue(appeared, "c2 should appear in c1's peer set")
    }
}
