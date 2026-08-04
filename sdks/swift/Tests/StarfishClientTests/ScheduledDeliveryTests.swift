import XCTest
@testable import StarfishClient

final class ScheduledDeliveryTests: XCTestCase {
    func testHoldsScheduledFrameUntilExecAt() async throws {
        let clock = makeClock()
        clock.apply(samples: [.init(offset: 0, rtt: 2, localTime: nowMilliseconds())])
        let delivered = expectation(description: "delivered")
        let count = TestCounter()
        let scheduler = ScheduledDelivery(clock: clock) { _ in
            count.increment()
            delivered.fulfill()
        }
        scheduler.handle(cue(execAt: clock.now() + 120))
        try await Task.sleep(nanoseconds: 40_000_000)
        XCTAssertEqual(count.value, 0)

        await fulfillment(of: [delivered], timeout: 0.3)
        XCTAssertEqual(count.value, 1)
    }

    func testUnsynchronizedAndPastCuesSurfaceImmediately() {
        let unsynchronized = makeClock()
        let received = TestCounter()
        let scheduler = ScheduledDelivery(clock: unsynchronized) { _ in
            received.increment()
        }
        scheduler.handle(cue(execAt: Int.max))

        let synchronized = makeClock()
        synchronized.apply(samples: [.init(offset: 0, rtt: 2, localTime: nowMilliseconds())])
        let pastScheduler = ScheduledDelivery(clock: synchronized) { _ in
            received.increment()
        }
        pastScheduler.handle(cue(execAt: synchronized.now() - 1))

        XCTAssertEqual(received.value, 2)
    }

    private func cue(execAt: Int) -> StarfishFrame {
        StarfishFrame(header: StarfishHeader(
            id: "cue", resource: "topic", method: "message", kind: .event,
            topic: "lights", execAt: execAt
        ))
    }

    private func makeClock() -> Clock {
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            webSocketFactory: { _ in MockWebSocketTransport() }
        )
        return Clock(connection: Connection(options: options))
    }

    private func nowMilliseconds() -> TimeInterval {
        Date().timeIntervalSince1970 * 1000
    }
}

private final class TestCounter: @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0
    func increment() { lock.withLock { count += 1 } }
    var value: Int { lock.withLock { count } }
}
