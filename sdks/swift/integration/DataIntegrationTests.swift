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
}
