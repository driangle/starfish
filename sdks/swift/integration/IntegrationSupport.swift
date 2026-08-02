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
    /// Pass `project` to bind the connection to a Project isolation scope (§3.5);
    /// `nil` resolves to the reserved "default" Project.
    static func makeClient(url: URL, name: String, project: String? = nil) -> StarfishClient {
        StarfishClient(options: StarfishClientOptions(
            server: url,
            project: project,
            client: ClientIdentity(name: name, role: "test"),
            auth: AuthOptions(type: "none"),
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

    /// A Project id unlikely to collide across tests or runs against a
    /// long-lived server.
    static func uniqueProject(_ prefix: String) -> String {
        let n = counter.next()
        let ms = Int(Date().timeIntervalSince1970 * 1000)
        return "swift-proj-\(prefix)-\(ms)-\(n)"
    }

    /// A pool name unlikely to collide across tests or runs against a long-lived
    /// server (analogous to `unique_pool` in the TS/Python suites).
    static func uniquePool(_ prefix: String = "pool") -> String {
        "pool-\(uniqueSession(prefix))"
    }

    /// Connect a client and join a throwaway "seed" session so pool ops that
    /// require an active session (`claim`/`accept`/`reject`/`assign`) are
    /// satisfied. Matchmaking routes the client into a *new* session on match, so
    /// this seed session is incidental — the same pattern as the Pool isolation
    /// tests in `MultiClientIntegrationTests`.
    static func makePoolClient(url: URL, name: String, project: String) async throws -> StarfishClient {
        let client = makeClient(url: url, name: name, project: project)
        _ = try await client.connect()
        _ = try await client.join(session: uniqueSession("pool-seed"), options: JoinOptions(create: true))
        return client
    }
}

// MARK: - Control plane (policy-based matchmaking)

extension Integration {
    /// Whether the server exposes the control-plane admin API, inferred from the
    /// management key the integration runner exports (only for the TypeScript
    /// server; see scripts/run-sdk-integration-tests.sh). Policy-based pool tests
    /// gate on this and skip gracefully when it is absent.
    static var hasControlPlane: Bool {
        !(ProcessInfo.processInfo.environment["STARFISH_MGMT_KEY"] ?? "").isEmpty
    }

    /// The control-plane HTTP base URL derived from the data-plane WebSocket URL
    /// (`ws://host/starfish` → `http://host`, `wss` → `https`).
    private static func adminBaseURL() -> URL? {
        guard let raw = ProcessInfo.processInfo.environment["STARFISH_SERVER_URL"],
              var components = URLComponents(string: raw) else { return nil }
        components.scheme = components.scheme == "wss" ? "https" : "http"
        components.path = ""
        return components.url
    }

    /// Provision a declared Project with matchmaking policies via the control-plane
    /// admin API (spec §26), mirroring `provision_project` in the Python suite.
    /// Returns true on HTTP 201, false otherwise so callers can skip gracefully.
    static func provisionProject(_ id: String, policies: [[String: Any]]) async -> Bool {
        guard let key = ProcessInfo.processInfo.environment["STARFISH_MGMT_KEY"], !key.isEmpty,
              let base = adminBaseURL() else { return false }

        var request = URLRequest(url: base.appendingPathComponent("admin/projects"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["id": id, "policies": policies])

        do {
            let (_, response) = try await URLSession.shared.data(for: request)
            return (response as? HTTPURLResponse)?.statusCode == 201
        } catch {
            return false
        }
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

/// Negative-assertion window: how long to wait before concluding no event fired,
/// mirroring `SHORT_TIMEOUT` in the TS/Python pool suites.
let SHORT_TIMEOUT: TimeInterval = 0.7

/// `XCTUnwrap` for an already-awaited optional. `XCTUnwrap` takes an autoclosure
/// that can't contain `await`, so `try XCTUnwrap(await x.value())` won't compile;
/// this plain function accepts the awaited value as an ordinary argument.
func require<T>(
    _ value: T?,
    _ message: String = "expected a non-nil value",
    file: StaticString = #filePath,
    line: UInt = #line
) throws -> T {
    try XCTUnwrap(value, message, file: file, line: line)
}

/// Captures the first value emitted by an AsyncStream. Create the waiter *before*
/// triggering the action that produces the event, then `await value()` — the
/// stream-view AsyncStreams buffer, so the event isn't lost even if it arrives
/// before the awaiting task runs. The analogue of `firstMatched`/`firstProposal`
/// in the TS/Python helpers.
final class EventWaiter<T: Sendable>: @unchecked Sendable {
    private let box = ResultBox<T>()
    private let task: Task<Void, Never>

    init(_ stream: AsyncStream<T>) {
        let box = self.box
        task = Task {
            for await value in stream {
                box.fulfill(value)
                break
            }
        }
    }

    deinit { task.cancel() }

    /// Non-consuming: safe to call repeatedly. A negative check
    /// (`value(timeout: SHORT_TIMEOUT) == nil`) leaves the waiter armed so a
    /// later positive `value()` can still observe a subsequent event — mirroring
    /// how `settledFalse` races a still-pending promise in the TS/Python suites.
    func value(timeout: TimeInterval = 3.0) async -> T? {
        await box.wait(timeout: timeout)
    }
}

/// Registers an `EventWaiter` on a stream synchronously. See `EventWaiter`.
func firstEvent<T: Sendable>(_ stream: AsyncStream<T>) -> EventWaiter<T> {
    EventWaiter(stream)
}

/// Collects the first `count` frames matching `predicate`, then fulfills. Create
/// before triggering the action that produces the frames. The analogue of
/// `collectPoolFrames` in the TS/Python helpers.
final class FrameCollector: @unchecked Sendable {
    /// Reference-typed accumulator so the `@Sendable` subscription closure mutates
    /// shared state through a captured `let` rather than through `self` (which
    /// isn't fully initialized when the closure is created).
    private final class Accumulator: @unchecked Sendable {
        let lock = NSLock()
        var frames: [StarfishFrame] = []
    }

    private let box = ResultBox<[StarfishFrame]>()
    private let unsubscribe: Unsubscribe

    init(client: StarfishClient, count: Int, predicate: @escaping @Sendable (StarfishFrame) -> Bool) {
        let box = self.box
        let acc = Accumulator()
        unsubscribe = client.on { frame in
            guard predicate(frame) else { return }
            acc.lock.lock()
            var completed: [StarfishFrame]?
            if acc.frames.count < count {
                acc.frames.append(frame)
                if acc.frames.count >= count { completed = acc.frames }
            }
            acc.lock.unlock()
            if let completed { box.fulfill(completed) }
        }
    }

    func value(timeout: TimeInterval = 3.0) async -> [StarfishFrame]? {
        defer { unsubscribe() }
        return await box.wait(timeout: timeout)
    }
}

/// Registers a `FrameCollector` synchronously. See `FrameCollector`.
func collect(
    on client: StarfishClient,
    count: Int,
    where predicate: @escaping @Sendable (StarfishFrame) -> Bool
) -> FrameCollector {
    FrameCollector(client: client, count: count, predicate: predicate)
}

/// A live counter of frames matching `predicate`, safe to read from any thread.
/// The analogue of `countPoolFrames` in the TS/Python helpers.
final class FrameCounter: @unchecked Sendable {
    private let lock = NSLock()
    private let state = LatestBox<Int>(0)
    private let unsubscribe: Unsubscribe

    init(client: StarfishClient, predicate: @escaping @Sendable (StarfishFrame) -> Bool) {
        let lock = self.lock
        let state = self.state
        unsubscribe = client.on { frame in
            guard predicate(frame) else { return }
            lock.lock()
            state.set(state.current + 1)
            lock.unlock()
        }
    }

    var count: Int { state.current }

    func stop() { unsubscribe() }
}

/// Registers a `FrameCounter` synchronously. See `FrameCounter`.
func countFrames(
    on client: StarfishClient,
    where predicate: @escaping @Sendable (StarfishFrame) -> Bool
) -> FrameCounter {
    FrameCounter(client: client, predicate: predicate)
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
