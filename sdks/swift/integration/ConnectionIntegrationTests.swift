import XCTest

import StarfishClient

final class ConnectionIntegrationTests: XCTestCase {
    func testConnectDisconnect() async throws {
        let url = try Integration.serverURL()
        let client = Integration.makeClient(url: url, name: "swift-test")

        _ = try await client.connect()
        defer { client.disconnect() }

        XCTAssertNotNil(client.clientId, "expected a client ID after connect")
        XCTAssertFalse(client.clientId?.isEmpty ?? true, "client ID should be non-empty")
    }
}
