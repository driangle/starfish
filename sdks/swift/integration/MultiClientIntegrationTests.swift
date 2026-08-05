import XCTest

import StarfishClient

// End-to-end conformance for the multi-client feature (protocol §3.5 Projects,
// §6.1 session instances, §25 rule 10), exercised through the public Swift SDK
// against a running server. Isolation is asserted through client-observable
// state (session membership, presence, data, pool matches) — the SDK runs over
// the wire and cannot inspect server internals.
//
// The authenticator scenario (project override / `project.forbidden`) needs a
// server configured with a custom authenticator and is covered by the server
// unit tests (servers/typescript/src/multi_client.test.ts,
// servers/golang/starfish/multi_client_test.go).
final class MultiClientIntegrationTests: XCTestCase {
    // MARK: - Project isolation

    func testSameNameDifferentProjectsIsolated() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("iso")
        let projA = Integration.uniqueProject("a")
        let projB = Integration.uniqueProject("b")

        let a = Integration.makeClient(url: url, name: "a", project: projA)
        let b = Integration.makeClient(url: url, name: "b", project: projB)
        _ = try await a.connect()
        _ = try await b.connect()
        defer { a.disconnect(); b.disconnect() }

        let aPeers = LatestBox<[ClientInfo]>([])
        let bPeers = LatestBox<[ClientInfo]>([])
        let ta = track(a.peers, into: aPeers)
        let tb = track(b.peers, into: bPeers)
        defer { ta.cancel(); tb.cancel() }

        _ = try await a.join(session: session, options: JoinOptions(create: true))
        _ = try await b.join(session: session, options: JoinOptions(create: true))

        XCTAssertEqual(a.project, projA)
        XCTAssertEqual(b.project, projB)

        // Give any (erroneous) cross-project membership time to propagate.
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertTrue(aPeers.current.isEmpty, "a should see no peers across projects")
        XCTAssertTrue(bPeers.current.isEmpty, "b should see no peers across projects")
    }

    func testPresenceDoesNotLeakAcrossProjects() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("iso-presence")

        let a = Integration.makeClient(url: url, name: "a", project: Integration.uniqueProject("a"))
        let b = Integration.makeClient(url: url, name: "b", project: Integration.uniqueProject("b"))
        _ = try await a.connect()
        _ = try await b.connect()
        defer { a.disconnect(); b.disconnect() }

        _ = try await a.join(session: session, options: JoinOptions(create: true))
        _ = try await b.join(session: session, options: JoinOptions(create: true))

        // b must NOT observe a's presence update.
        let waiter = listen(on: b) {
            $0.header.resource == "presence" && $0.header.method == "updated"
        }
        try a.presence.set(AnyCodable(["status": "ready"]))

        let leaked = await waiter.value(timeout: 0.5)
        XCTAssertNil(leaked, "presence must not leak across projects")
    }

    func testDataDoesNotLeakAcrossProjects() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("iso-data")

        let a = Integration.makeClient(url: url, name: "a", project: Integration.uniqueProject("a"))
        let b = Integration.makeClient(url: url, name: "b", project: Integration.uniqueProject("b"))
        _ = try await a.connect()
        _ = try await b.connect()
        defer { a.disconnect(); b.disconnect() }

        _ = try await a.join(session: session, options: JoinOptions(create: true))
        _ = try await b.join(session: session, options: JoinOptions(create: true))

        _ = try await a.state.set(SetOptions(key: "score", scope: .session, op: .replace, value: AnyCodable(42)))

        let aRead = try await a.state.get(key: "score", scope: .session)
        let bRead = try await b.state.get(key: "score", scope: .session)
        XCTAssertEqual(aRead.value?.value as? Int, 42)
        // b's identically-named session in another project has an independent,
        // empty store: the key is absent (version 0) and never sees a's value.
        XCTAssertEqual(bRead.version, 0, "b's state store must be isolated")
        XCTAssertNotEqual(bRead.value?.value as? Int, 42)
    }

    // MARK: - Session instances

    func testDifferentInstancesAreDistinct() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("inst")
        let proj = Integration.uniqueProject("shared")

        let a = Integration.makeClient(url: url, name: "a", project: proj)
        let b = Integration.makeClient(url: url, name: "b", project: proj)
        _ = try await a.connect()
        _ = try await b.connect()
        defer { a.disconnect(); b.disconnect() }

        let aPeers = LatestBox<[ClientInfo]>([])
        let bPeers = LatestBox<[ClientInfo]>([])
        let ta = track(a.peers, into: aPeers)
        let tb = track(b.peers, into: bPeers)
        defer { ta.cancel(); tb.cancel() }

        _ = try await a.join(session: session, options: JoinOptions(create: true, instance: "monday"))
        _ = try await b.join(session: session, options: JoinOptions(create: true, instance: "tuesday"))

        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertTrue(aPeers.current.isEmpty, "monday instance should see no peers")
        XCTAssertTrue(bPeers.current.isEmpty, "tuesday instance should see no peers")
    }

    func testSameTripleMerges() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("inst-merge")
        let proj = Integration.uniqueProject("shared")

        let a = Integration.makeClient(url: url, name: "a", project: proj)
        let b = Integration.makeClient(url: url, name: "b", project: proj)
        _ = try await a.connect()
        _ = try await b.connect()
        defer { a.disconnect(); b.disconnect() }

        let aPeers = LatestBox<[ClientInfo]>([])
        let ta = track(a.peers, into: aPeers)
        defer { ta.cancel() }

        _ = try await a.join(session: session, options: JoinOptions(create: true, instance: "monday"))
        _ = try await b.join(session: session, options: JoinOptions(create: true, instance: "monday"))

        let bId = b.clientId
        let merged = await waitUntil { aPeers.current.contains { $0.id == bId } }
        XCTAssertTrue(merged, "same (project, name, instance) should merge")
    }

    // MARK: - Backwards compatibility

    func testDefaultProjectAndInstanceMerge() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("compat")

        // Clients omitting project and instance behave as "default"/"default".
        let a = Integration.makeClient(url: url, name: "a")
        let b = Integration.makeClient(url: url, name: "b")
        _ = try await a.connect()
        _ = try await b.connect()
        defer { a.disconnect(); b.disconnect() }

        let aPeers = LatestBox<[ClientInfo]>([])
        let ta = track(a.peers, into: aPeers)
        defer { ta.cancel() }

        _ = try await a.join(session: session, options: JoinOptions(create: true))
        _ = try await b.join(session: session, options: JoinOptions(create: true))

        XCTAssertEqual(a.project, "default")
        XCTAssertEqual(b.project, "default")
        let bId = b.clientId
        let merged = await waitUntil { aPeers.current.contains { $0.id == bId } }
        XCTAssertTrue(merged, "default project/instance clients should merge")
    }

    // MARK: - Ambiguous instance

    func testAmbiguousInstanceRejected() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("ambiguous")
        let a = Integration.makeClient(url: url, name: "a", project: Integration.uniqueProject("a"))
        _ = try await a.connect()
        defer { a.disconnect() }

        _ = try await a.join(session: session, options: JoinOptions(create: true, instance: "monday"))

        do {
            _ = try await a.join(session: session, options: JoinOptions(create: true, instance: "tuesday"))
            XCTFail("expected ambiguous instance to be rejected")
        } catch let error as StarfishError {
            XCTAssertEqual(error.serverCode, "session.ambiguous_instance")
        }
    }

    func testRejoinSameInstanceSucceeds() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("rejoin")
        let a = Integration.makeClient(url: url, name: "a", project: Integration.uniqueProject("a"))
        _ = try await a.connect()
        defer { a.disconnect() }

        _ = try await a.join(session: session, options: JoinOptions(create: true, instance: "monday"))
        // Same (name, instance) again is not ambiguous.
        _ = try await a.join(session: session, options: JoinOptions(create: true, instance: "monday"))
    }

    // MARK: - Pool isolation

    func testPoolMatchmakingPairsOnlyWithinProject() async throws {
        let url = try Integration.serverURL()
        let pool = "pool-\(Integration.uniqueSession("iso"))"

        let a = Integration.makeClient(url: url, name: "a", project: Integration.uniqueProject("a"))
        let b = Integration.makeClient(url: url, name: "b", project: Integration.uniqueProject("b"))
        _ = try await a.connect()
        _ = try await b.connect()
        defer { a.disconnect(); b.disconnect() }

        // Pool entry requires a session (SDK contract); the session is incidental.
        _ = try await a.join(session: Integration.uniqueSession("pa"), options: JoinOptions(create: true))
        _ = try await b.join(session: Integration.uniqueSession("pb"), options: JoinOptions(create: true))

        let matched = LatestBox<Bool>(false)
        let ta = Task { for await _ in a.pool.matched { matched.set(true) } }
        let tb = Task { for await _ in b.pool.matched { matched.set(true) } }
        defer { ta.cancel(); tb.cancel() }

        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, create: true))
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, create: true))

        try await Task.sleep(nanoseconds: 800_000_000)
        XCTAssertFalse(matched.current, "cross-project pools must not match")
    }

    func testPoolMatchmakingPairsWithinProject() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("shared")
        let pool = "pool-\(Integration.uniqueSession("match"))"

        let a = Integration.makeClient(url: url, name: "a", project: proj)
        let b = Integration.makeClient(url: url, name: "b", project: proj)
        _ = try await a.connect()
        _ = try await b.connect()
        defer { a.disconnect(); b.disconnect() }

        _ = try await a.join(session: Integration.uniqueSession("pa"), options: JoinOptions(create: true))
        _ = try await b.join(session: Integration.uniqueSession("pb"), options: JoinOptions(create: true))

        let aMatched = ResultBox<PoolMatchedEvent>()
        let bMatched = ResultBox<PoolMatchedEvent>()
        let ta = Task { for await ev in a.pool.matched { aMatched.fulfill(ev); break } }
        let tb = Task { for await ev in b.pool.matched { bMatched.fulfill(ev); break } }
        defer { ta.cancel(); tb.cancel() }

        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, create: true))
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, create: true))

        let ma = await aMatched.wait(timeout: 3.0)
        let mb = await bMatched.wait(timeout: 3.0)
        XCTAssertEqual(ma?.pool, pool)
        XCTAssertEqual(mb?.pool, pool)
    }
}
