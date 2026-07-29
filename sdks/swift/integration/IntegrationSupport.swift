import Foundation
import XCTest

import StarfishClient

// Shared helpers for the Swift SDK integration suite. These exercise the public
// SDK surface against a running Starfish server, mirroring the Go SDK's
// `helpers_test.go` and the Python SDK's `conftest.py`.
//
// Every test is guarded by STARFISH_SERVER_URL: when it is unset, `serverURL()`
// throws `XCTSkip` so a plain `swift test` (no server) compiles and skips these
// cleanly. Enable with e.g. STARFISH_SERVER_URL=ws://localhost:4080/starfish.

enum Integration {
    /// The server to test against, skipping the test when unset.
    static func serverURL() throws -> URL {
        guard let raw = ProcessInfo.processInfo.environment["STARFISH_SERVER_URL"],
              !raw.isEmpty,
              let url = URL(string: raw) else {
            throw XCTSkip("STARFISH_SERVER_URL not set; skipping integration test")
        }
        return url
    }

    /// Builds a test client with the standard test identity and reconnect off.
    /// Pass `namespace` to bind the connection to an isolation namespace (§3.5);
    /// `nil` resolves to the reserved "default" namespace.
    static func makeClient(url: URL, name: String, namespace: String? = nil) -> StarfishClient {
        StarfishClient(options: StarfishClientOptions(
            server: url,
            namespace: namespace,
            client: ClientIdentity(name: name, role: "test"),
            auth: AuthConfig(type: "none"),
            reconnect: ReconnectOptions(enabled: false)
        ))
    }

    private static let counter = Counter()

    /// A session name unlikely to collide across tests or runs against a
    /// long-lived server.
    static func uniqueSession(_ prefix: String) -> String {
        let n = counter.next()
        let ms = Int(Date().timeIntervalSince1970 * 1000)
        return "swift-sdk-\(prefix)-\(ms)-\(n)"
    }

    /// A namespace unlikely to collide across tests or runs against a
    /// long-lived server.
    static func uniqueNamespace(_ prefix: String) -> String {
        let n = counter.next()
        let ms = Int(Date().timeIntervalSince1970 * 1000)
        return "swift-ns-\(prefix)-\(ms)-\(n)"
    }
}

// MARK: - Async waiting

/// Subscribes to `client` immediately and captures the first frame matching
/// `predicate`. Create the waiter *before* triggering the action that produces
/// the frame, then `await value()` -- this avoids the race where the frame
/// arrives before the subscription is registered.
final class FrameWaiter: @unchecked Sendable {
    private let box = ResultBox<StarfishFrame>()
    private let unsubscribe: Unsubscribe

    init(client: StarfishClient, predicate: @escaping @Sendable (StarfishFrame) -> Bool) {
        let box = self.box
        unsubscribe = client.on { frame in
            if predicate(frame) { box.fulfill(frame) }
        }
    }

    func value(timeout: TimeInterval = 2.0) async -> StarfishFrame? {
        defer { unsubscribe() }
        return await box.wait(timeout: timeout)
    }
}

/// Registers a `FrameWaiter` synchronously. See `FrameWaiter`.
func listen(
    on client: StarfishClient,
    where predicate: @escaping @Sendable (StarfishFrame) -> Bool
) -> FrameWaiter {
    FrameWaiter(client: client, predicate: predicate)
}

/// Polls `condition` until it is true or `timeout` elapses.
@discardableResult
func waitUntil(timeout: TimeInterval = 2.0, _ condition: @escaping @Sendable () -> Bool) async -> Bool {
    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
        if condition() { return true }
        try? await Task.sleep(nanoseconds: 20_000_000)
    }
    return condition()
}

/// Continuously records the latest value emitted by an AsyncStream. Cancel the
/// returned task to stop observing.
@discardableResult
func track<T: Sendable>(_ stream: AsyncStream<T>, into box: LatestBox<T>) -> Task<Void, Never> {
    Task {
        for await value in stream {
            box.set(value)
        }
    }
}

// MARK: - Thread-safe boxes

/// A write-once value that async callers can await with a timeout.
final class ResultBox<T: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var value: T?

    func fulfill(_ v: T) {
        lock.lock()
        if value == nil { value = v }
        lock.unlock()
    }

    private var current: T? {
        lock.lock()
        defer { lock.unlock() }
        return value
    }

    func wait(timeout: TimeInterval) async -> T? {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if let v = current { return v }
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        return current
    }
}

/// Holds the most recent value from a stream, safe to read from any thread.
final class LatestBox<T: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var value: T

    init(_ initial: T) { value = initial }

    func set(_ v: T) {
        lock.lock()
        value = v
        lock.unlock()
    }

    var current: T {
        lock.lock()
        defer { lock.unlock() }
        return value
    }
}

/// A monotonic counter for unique session names.
final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var n = 0

    func next() -> Int {
        lock.lock()
        defer { lock.unlock() }
        n += 1
        return n
    }
}
