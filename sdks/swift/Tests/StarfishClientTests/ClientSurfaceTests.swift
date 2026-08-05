import XCTest
@testable import StarfishClient

/// Locks the restructured public client surface: namespaced sub-objects, the
/// optional `rtc`/`media` planes (nil when RTC is disabled), and the async-native
/// reactive properties.
final class ClientSurfaceTests: XCTestCase {

    private func makeClient(rtc: RTCOptions? = nil) -> StarfishClient {
        StarfishClient(options: StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            reconnect: ReconnectOptions(enabled: false),
            webSocketFactory: { _ in MockWebSocketTransport() },
            rtc: rtc
        ))
    }

    func testSubsystemAccessorsArePresent() {
        let client = makeClient()
        // Domain sub-objects are always available.
        XCTAssertNotNil(client.pool)
        XCTAssertNotNil(client.presence)
        XCTAssertNotNil(client.state)
        XCTAssertNotNil(client.topics)
        XCTAssertNotNil(client.messaging)
    }

    func testRTCAndMediaAreNilWhenDisabled() {
        let client = makeClient(rtc: nil)
        // "RTC not enabled" is a nil sub-object, not a thrown error.
        XCTAssertNil(client.rtc)
        XCTAssertNil(client.media)
    }

    func testRTCPlaneIsPresentWhenEnabled() {
        let client = makeClient(rtc: RTCOptions())
        XCTAssertNotNil(client.rtc)
        // Fresh plane has no peers.
        XCTAssertEqual(client.rtc?.peers().count, 0)
        XCTAssertEqual(client.rtc?.connectedPeers().count, 0)
    }

    func testReactiveSnapshotsStartEmpty() {
        let client = makeClient()
        // Public snapshot properties (no `$`) read the current value.
        XCTAssertTrue(client.pool.members.isEmpty)
        XCTAssertTrue(client.presence.presence.isEmpty)
        XCTAssertTrue(client.media == nil)
    }

    func testReactiveStreamIsAsyncStream() async {
        let client = makeClient()
        // The update streams are Swift-native AsyncStreams; a fresh one yields
        // nothing until a change occurs, so a bounded wait returns nil.
        let stream = client.pool.membersUpdates
        let firstWithTimeout = await withTaskGroup(of: [PoolMember]?.self) { group -> [PoolMember]? in
            group.addTask { for await value in stream { return value }; return nil }
            group.addTask { try? await Task.sleep(nanoseconds: 100_000_000); return nil }
            let result = await group.next() ?? nil
            group.cancelAll()
            return result
        }
        XCTAssertNil(firstWithTimeout, "no membership change occurred")
    }
}
