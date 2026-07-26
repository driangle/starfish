import XCTest

import StarfishClient

final class PresenceIntegrationTests: XCTestCase {
    func testPeerObservesPresence() async throws {
        let url = try Integration.serverURL()
        let setter = Integration.makeClient(url: url, name: "presence-setter")
        let watcher = Integration.makeClient(url: url, name: "presence-watcher")
        _ = try await setter.connect()
        _ = try await watcher.connect()
        defer { setter.disconnect(); watcher.disconnect() }

        let session = Integration.uniqueSession("presence")
        _ = try await setter.join(session: session, options: JoinOptions(create: true))
        _ = try await watcher.join(session: session, options: JoinOptions(create: true))

        // Observe the raw presence-update event from the setter.
        let waiter = listen(on: watcher) {
            $0.header.resource == "presence"
                && $0.header.method == "updated"
                && $0.header.from == setter.clientId
        }

        try setter.presence.set(AnyCodable(["status": "ready"]))

        let frame = await waiter.value()
        XCTAssertNotNil(frame, "timed out waiting for presence update")
        // Presence payload is the raw object -- not wrapped in a `data` envelope.
        XCTAssertEqual(frame?.payloadString("status"), "ready")
    }
}
