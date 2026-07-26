import XCTest

import StarfishClient

final class ClockIntegrationTests: XCTestCase {
    func testClockSync() async throws {
        let url = try Integration.serverURL()
        let client = Integration.makeClient(url: url, name: "clock-test")
        _ = try await client.connect()
        defer { client.disconnect() }

        _ = try await client.clock.sync()

        let serverNow = client.clock.now()
        let localNow = Int(Date().timeIntervalSince1970 * 1000)

        // The synchronized server clock should track local time closely.
        let drift = serverNow - localNow
        XCTAssertLessThan(abs(drift), 10_000, "clock drift too large: \(drift)ms")
    }
}
