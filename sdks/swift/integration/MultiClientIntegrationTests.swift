import XCTest

import StarfishClient

// End-to-end conformance for the multi-client feature (protocol §3.5 namespaces,
// §6.1 session instances, §25 rule 10), exercised through the public Swift SDK
// against a running server. Isolation is asserted through client-observable
// state (session membership, presence, data, pool matches) — the SDK runs over
// the wire and cannot inspect server internals.
//
// The authenticator scenario (namespace override / `namespace.forbidden`) needs
// a server configured with a custom authenticator and is covered by the server
// unit tests (servers/typescript/src/multi_client.test.ts,
// servers/golang/starfish/multi_client_test.go).
final class MultiClientIntegrationTests: XCTestCase {
    // MARK: - Namespace isolation

    func testSameNameDifferentNamespacesIsolated() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("iso")
        let nsA = Integration.uniqueNamespace("a")
        let nsB = Integration.uniqueNamespace("b")

        let a = Integration.makeClient(url: url, name: "a", namespace: nsA)
        let b = Integration.makeClient(url: url, name: "b", namespace: nsB)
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

        XCTAssertEqual(a.namespace, nsA)
        XCTAssertEqual(b.namespace, nsB)

        // Give any (erroneous) cross-namespace membership time to propagate.
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertTrue(aPeers.current.isEmpty, "a should see no peers across namespaces")
        XCTAssertTrue(bPeers.current.isEmpty, "b should see no peers across namespaces")
    }

    func testPresenceDoesNotLeakAcrossNamespaces() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("iso-presence")

        let a = Integration.makeClient(url: url, name: "a", namespace: Integration.uniqueNamespace("a"))
        let b = Integration.makeClient(url: url, name: "b", namespace: Integration.uniqueNamespace("b"))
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
        XCTAssertNil(leaked, "presence must not leak across namespaces")
    }

    func testDataDoesNotLeakAcrossNamespaces() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("iso-data")

        let a = Integration.makeClient(url: url, name: "a", namespace: Integration.uniqueNamespace("a"))
        let b = Integration.makeClient(url: url, name: "b", namespace: Integration.uniqueNamespace("b"))
        _ = try await a.connect()
        _ = try await b.connect()
        defer { a.disconnect(); b.disconnect() }

        _ = try await a.join(session: session, options: JoinOptions(create: true))
        _ = try await b.join(session: session, options: JoinOptions(create: true))

        _ = try await a.save(SaveOptions(key: "score", scope: .session, op: .replace, data: AnyCodable(42)))

        let aRead = try await a.get(key: "score", scope: .session)
        let bRead = try await b.get(key: "score", scope: .session)
        XCTAssertEqual(aRead.data?.value as? Int, 42)
        // b's identically-named session in another namespace has an independent,
        // empty store: the key is absent (version 0) and never sees a's value.
        XCTAssertEqual(bRead.version, 0, "b's data store must be isolated")
        XCTAssertNotEqual(bRead.data?.value as? Int, 42)
    }

    // MARK: - Session instances

    func testDifferentInstancesAreDistinct() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("inst")
        let ns = Integration.uniqueNamespace("shared")

        let a = Integration.makeClient(url: url, name: "a", namespace: ns)
        let b = Integration.makeClient(url: url, name: "b", namespace: ns)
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
        let ns = Integration.uniqueNamespace("shared")

        let a = Integration.makeClient(url: url, name: "a", namespace: ns)
        let b = Integration.makeClient(url: url, name: "b", namespace: ns)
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
        XCTAssertTrue(merged, "same (namespace, name, instance) should merge")
    }

    // MARK: - Backwards compatibility

    func testDefaultNamespaceAndInstanceMerge() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("compat")

        // Clients omitting namespace and instance behave as "default"/"default".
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

        XCTAssertEqual(a.namespace, "default")
        XCTAssertEqual(b.namespace, "default")
        let bId = b.clientId
        let merged = await waitUntil { aPeers.current.contains { $0.id == bId } }
        XCTAssertTrue(merged, "default namespace/instance clients should merge")
    }

    // MARK: - Ambiguous instance

    func testAmbiguousInstanceRejected() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("ambiguous")
        let a = Integration.makeClient(url: url, name: "a", namespace: Integration.uniqueNamespace("a"))
        _ = try await a.connect()
        defer { a.disconnect() }

        _ = try await a.join(session: session, options: JoinOptions(create: true, instance: "monday"))

        do {
            _ = try await a.join(session: session, options: JoinOptions(create: true, instance: "tuesday"))
            XCTFail("expected ambiguous instance to be rejected")
        } catch let error as StarfishError {
            XCTAssertEqual(serverCode(of: error), "session.ambiguous_instance")
        }
    }

    func testRejoinSameInstanceSucceeds() async throws {
        let url = try Integration.serverURL()
        let session = Integration.uniqueSession("rejoin")
        let a = Integration.makeClient(url: url, name: "a", namespace: Integration.uniqueNamespace("a"))
        _ = try await a.connect()
        defer { a.disconnect() }

        _ = try await a.join(session: session, options: JoinOptions(create: true, instance: "monday"))
        // Same (name, instance) again is not ambiguous.
        _ = try await a.join(session: session, options: JoinOptions(create: true, instance: "monday"))
    }

    // MARK: - Pool isolation

    func testPoolMatchmakingPairsOnlyWithinNamespace() async throws {
        let url = try Integration.serverURL()
        let pool = "pool-\(Integration.uniqueSession("iso"))"

        let a = Integration.makeClient(url: url, name: "a", namespace: Integration.uniqueNamespace("a"))
        let b = Integration.makeClient(url: url, name: "b", namespace: Integration.uniqueNamespace("b"))
        _ = try await a.connect()
        _ = try await b.connect()
        defer { a.disconnect(); b.disconnect() }

        // Pool entry requires a session (SDK contract); the session is incidental.
        _ = try await a.join(session: Integration.uniqueSession("pa"), options: JoinOptions(create: true))
        _ = try await b.join(session: Integration.uniqueSession("pb"), options: JoinOptions(create: true))

        let matched = LatestBox<Bool>(false)
        let ua = a.pool.matched$.subscribe { _ in matched.set(true) }
        let ub = b.pool.matched$.subscribe { _ in matched.set(true) }
        defer { ua(); ub() }

        _ = try await a.enterPool(PoolEnterOptions(groupSize: 2, create: true), pool: pool)
        _ = try await b.enterPool(PoolEnterOptions(groupSize: 2, create: true), pool: pool)

        try await Task.sleep(nanoseconds: 800_000_000)
        XCTAssertFalse(matched.current, "cross-namespace pools must not match")
    }

    func testPoolMatchmakingPairsWithinNamespace() async throws {
        let url = try Integration.serverURL()
        let ns = Integration.uniqueNamespace("shared")
        let pool = "pool-\(Integration.uniqueSession("match"))"

        let a = Integration.makeClient(url: url, name: "a", namespace: ns)
        let b = Integration.makeClient(url: url, name: "b", namespace: ns)
        _ = try await a.connect()
        _ = try await b.connect()
        defer { a.disconnect(); b.disconnect() }

        _ = try await a.join(session: Integration.uniqueSession("pa"), options: JoinOptions(create: true))
        _ = try await b.join(session: Integration.uniqueSession("pb"), options: JoinOptions(create: true))

        let aMatched = ResultBox<PoolMatchResult>()
        let bMatched = ResultBox<PoolMatchResult>()
        let ua = a.pool.matched$.subscribe { aMatched.fulfill($0) }
        let ub = b.pool.matched$.subscribe { bMatched.fulfill($0) }
        defer { ua(); ub() }

        _ = try await a.enterPool(PoolEnterOptions(groupSize: 2, create: true), pool: pool)
        _ = try await b.enterPool(PoolEnterOptions(groupSize: 2, create: true), pool: pool)

        let ma = await aMatched.wait(timeout: 3.0)
        let mb = await bMatched.wait(timeout: 3.0)
        XCTAssertEqual(ma?.pool, pool)
        XCTAssertEqual(mb?.pool, pool)
    }
}

/// Extracts the server protocol error code from a StarfishError. Server errors
/// surface as `.serverError` with the protocol code in `details["code"]`.
private func serverCode(of error: StarfishError) -> String? {
    (error.details?.value as? [String: Any])?["code"] as? String
}
