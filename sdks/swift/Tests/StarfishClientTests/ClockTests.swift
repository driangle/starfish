import XCTest
@testable import StarfishClient

final class ClockTests: XCTestCase {

    func testNowReturnsCurrentTimeWithOffset() {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            webSocketFactory: { _ in mock }
        )
        let conn = Connection(options: options)
        let clock = Clock(connection: conn)

        let before = Int(Date().timeIntervalSince1970 * 1000)
        let now = clock.now()
        let after = Int(Date().timeIntervalSince1970 * 1000)

        // With zero offset, now() should be close to Date.now
        XCTAssertTrue(now >= before && now <= after + 1)
    }

    func testInitialOffset() {
        let mock = MockWebSocketTransport()
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            webSocketFactory: { _ in mock }
        )
        let conn = Connection(options: options)
        let clock = Clock(connection: conn)

        XCTAssertEqual(clock.offset, 0)
        XCTAssertEqual(clock.error, .infinity)
        XCTAssertFalse(clock.synchronized)
    }

    func testMinimumRTTSampleSetsOffsetAndError() {
        let clock = makeClock(now: { 1_000 })
        clock.apply(samples: [
            .init(offset: 100, rtt: 40, localTime: 900),
            .init(offset: 25, rtt: 10, localTime: 900),
            .init(offset: -500, rtt: 80, localTime: 900),
        ])

        XCTAssertEqual(clock.offset, 25, accuracy: 0.001)
        XCTAssertEqual(clock.error, 5, accuracy: 0.001)
        XCTAssertTrue(clock.synchronized)
        XCTAssertEqual(clock.now(), 1_025)
    }

    func testNowExtrapolatesMeasuredDrift() {
        let time = TestTime(1_000)
        let clock = makeClock(now: { time.value })
        clock.apply(samples: [.init(offset: 10, rtt: 4, localTime: 1_000)])
        clock.apply(samples: [.init(offset: 20, rtt: 4, localTime: 2_000)])
        time.value = 3_000

        XCTAssertEqual(clock.offset, 30, accuracy: 0.001)
        XCTAssertEqual(clock.now(), 3_030)
    }

    private func makeClock(now: @escaping @Sendable () -> TimeInterval) -> Clock {
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            webSocketFactory: { _ in MockWebSocketTransport() }
        )
        return Clock(connection: Connection(options: options), localNow: now)
    }
}

private final class TestTime: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: TimeInterval
    init(_ value: TimeInterval) { stored = value }
    var value: TimeInterval {
        get { lock.withLock { stored } }
        set { lock.withLock { stored = newValue } }
    }
}
