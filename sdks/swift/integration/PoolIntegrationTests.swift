import Foundation
import XCTest

import StarfishClient

// End-to-end conformance for the pool matchmaking modes (spec §7.3, §7.9)
// exercised through the public Swift SDK against a running server, ported from
// the TypeScript (sdks/typescript/integration/pool.test.ts + pool-errors.test.ts)
// and Python (sdks/python/integration/test_pool.py) suites.
//
// The Swift Pool API supports all five modes — auto, claim, mutual, propose, and
// delegated (PoolMode in Types.swift) — so this suite covers all five, plus the
// server error codes and one control-plane-gated policy-entry scenario.
//
// These tests cannot inspect server internals, so behavior is asserted purely
// through client-observable state: `pool.matched`, `pool.members`,
// `pool.proposals`, `pool.claimRejected`, the raw frame stream (`client.on`), and
// the errors thrown by awaited ops.
//
// Member-event visibility differs by mode: auto emits none; claim/mutual/propose
// broadcast to all members; delegated only to the matchmaker-role client.
//
// The ad-hoc (`create: true`) modes need no control plane, so this suite runs
// against every server in the CI matrix (Go, TypeScript, Python). Only the
// policy-entry scenario needs control-plane provisioning; it skips gracefully via
// `Integration.hasControlPlane` when the server was started without a management
// key (i.e. every server except TypeScript in the runner).
final class PoolIntegrationTests: XCTestCase {
    // MARK: - Helpers

    private func memberIds(_ members: [PoolMember]) -> [String] { members.map { $0.id } }

    private func isPoolFrame(_ frame: StarfishFrame, method: String) -> Bool {
        frame.header.resource == "pool" && frame.header.method == method
    }

    /// The error code of a fire-and-forget pool op's error response, delivered on
    /// the frame stream (payload `status: "error"`) rather than thrown.
    private func firstPoolErrorCode(on client: StarfishClient) -> FrameWaiter {
        listen(on: client) {
            $0.header.resource == "pool" && $0.payloadString("status") == "error"
        }
    }

    private func poolErrorCode(_ frame: StarfishFrame?) -> String? {
        (frame?.payloadValue("error") as? [String: Any])?["code"] as? String
    }

    // MARK: - Auto mode

    func testAutoFifoPairMatch() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("auto")
        let pool = Integration.uniquePool("auto")

        let a = try await Integration.makePoolClient(url: url, name: "auto-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "auto-b", project: proj)
        defer { a.disconnect(); b.disconnect() }
        let aId = try XCTUnwrap(a.clientId)
        let bId = try XCTUnwrap(b.clientId)

        let matchA = firstEvent(a.pool.matched)
        let matchB = firstEvent(b.pool.matched)

        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .auto, create: true))
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .auto, create: true))

        let ra = try require(await matchA.value())
        let rb = try require(await matchB.value())

        XCTAssertEqual(ra.pool, pool)
        XCTAssertFalse(ra.session.isEmpty)
        XCTAssertEqual(ra.session, rb.session)
        XCTAssertTrue(ra.peers.map { $0.id }.contains(bId))
        XCTAssertTrue(rb.peers.map { $0.id }.contains(aId))
    }

    func testAutoFilterMatch() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("auto-filter")
        let pool = Integration.uniquePool("auto-filter")

        let host = try await Integration.makePoolClient(url: url, name: "host", project: proj)
        let spectator = try await Integration.makePoolClient(url: url, name: "spectator", project: proj)
        let guest = try await Integration.makePoolClient(url: url, name: "guest", project: proj)
        defer { host.disconnect(); spectator.disconnect(); guest.disconnect() }
        let guestId = try XCTUnwrap(guest.clientId)

        let matchHost = firstEvent(host.pool.matched)
        let matchGuest = firstEvent(guest.pool.matched)
        let spectatorMatched = firstEvent(spectator.pool.matched)

        // host wants a guest; spectator wants a host but is neither party's target.
        _ = try await host.pool.enter(pool, options: PoolEnterOptions(
            groupSize: 2, mode: .auto,
            attributes: ["role": AnyCodable("host")], filter: ["role": "guest"], create: true
        ))
        _ = try await spectator.pool.enter(pool, options: PoolEnterOptions(
            groupSize: 2, mode: .auto,
            attributes: ["role": AnyCodable("spectator")], filter: ["role": "host"], create: true
        ))

        // host + spectator cannot pair (spectator is not a guest), so no match yet.
        let noEarlyMatch = await matchHost.value(timeout: SHORT_TIMEOUT)
        XCTAssertNil(noEarlyMatch, "host must not match the spectator")

        // guest completes the mutually-compatible host/guest pair.
        _ = try await guest.pool.enter(pool, options: PoolEnterOptions(
            groupSize: 2, mode: .auto,
            attributes: ["role": AnyCodable("guest")], filter: ["role": "host"], create: true
        ))

        let rHost = try require(await matchHost.value())
        let rGuest = try require(await matchGuest.value())
        XCTAssertEqual(rHost.session, rGuest.session)
        XCTAssertTrue(rHost.peers.map { $0.id }.contains(guestId))

        let spectatorEvent = await spectatorMatched.value(timeout: SHORT_TIMEOUT)
        XCTAssertNil(spectatorEvent, "spectator must not match")
    }

    func testAutoFilterMismatchBlocksMatchAndEmitsNoMemberEvents() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("auto-mismatch")
        let pool = Integration.uniquePool("auto-mismatch")

        let a = try await Integration.makePoolClient(url: url, name: "auto-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "auto-b", project: proj)
        defer { a.disconnect(); b.disconnect() }

        let matchA = firstEvent(a.pool.matched)
        let matchB = firstEvent(b.pool.matched)
        let joinedA = countFrames(on: a) { self.isPoolFrame($0, method: "member-joined") }
        let joinedB = countFrames(on: b) { self.isPoolFrame($0, method: "member-joined") }
        defer { joinedA.stop(); joinedB.stop() }

        // Incompatible @self filters: each only matches peers sharing its language.
        _ = try await a.pool.enter(pool, options: PoolEnterOptions(
            groupSize: 2, mode: .auto,
            attributes: ["language": AnyCodable("en")], filter: ["language": "@self"], create: true
        ))
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(
            groupSize: 2, mode: .auto,
            attributes: ["language": AnyCodable("fr")], filter: ["language": "@self"], create: true
        ))

        let noMatchA = await matchA.value(timeout: SHORT_TIMEOUT)
        let noMatchB = await matchB.value(timeout: SHORT_TIMEOUT)
        XCTAssertNil(noMatchA)
        XCTAssertNil(noMatchB)
        // auto mode never surfaces member visibility.
        XCTAssertEqual(joinedA.count, 0)
        XCTAssertEqual(joinedB.count, 0)
    }

    func testAutoMemberInvisibility() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("auto-invisible")
        let pool = Integration.uniquePool("auto-invisible")

        let a = try await Integration.makePoolClient(url: url, name: "auto-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "auto-b", project: proj)
        defer { a.disconnect(); b.disconnect() }

        let joinedA = countFrames(on: a) { self.isPoolFrame($0, method: "member-joined") }
        defer { joinedA.stop() }

        // groupSize 3 with only two present: they wait, so no immediate match.
        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 3, mode: .auto, create: true))
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(groupSize: 3, mode: .auto, create: true))

        try await Task.sleep(nanoseconds: UInt64(SHORT_TIMEOUT * 1_000_000_000))

        XCTAssertEqual(joinedA.count, 0)
        XCTAssertTrue(a.pool.members.isEmpty)
        XCTAssertTrue(b.pool.members.isEmpty)
    }

    // MARK: - Claim mode

    func testClaimImmediateMatchExposesRoster() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("claim")
        let pool = Integration.uniquePool("claim")

        let a = try await Integration.makePoolClient(url: url, name: "claim-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "claim-b", project: proj)
        defer { a.disconnect(); b.disconnect() }
        let aId = try XCTUnwrap(a.clientId)
        let bId = try XCTUnwrap(b.clientId)

        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .claim, create: true))

        // The second joiner sees the existing member in its enter-response roster.
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .claim, create: true))
        XCTAssertTrue(memberIds(b.pool.members).contains(aId))

        let matchA = firstEvent(a.pool.matched)
        let matchB = firstEvent(b.pool.matched)
        try a.pool.claim(pool: pool, target: bId)

        let ra = try require(await matchA.value())
        let rb = try require(await matchB.value())
        XCTAssertEqual(ra.session, rb.session)
        XCTAssertFalse(ra.session.isEmpty)
    }

    func testClaimMemberVisibilityJoinAndMatchedDeparture() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("claim-vis")
        let pool = Integration.uniquePool("claim-vis")

        let a = try await Integration.makePoolClient(url: url, name: "claim-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "claim-b", project: proj)
        let c = try await Integration.makePoolClient(url: url, name: "claim-c", project: proj)
        defer { a.disconnect(); b.disconnect(); c.disconnect() }
        let aId = try XCTUnwrap(a.clientId)
        let bId = try XCTUnwrap(b.clientId)

        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .claim, create: true))

        // a's roster grows as b then c join (pool.member-joined).
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .claim, create: true))
        let sawB = await waitUntil { self.memberIds(a.pool.members).contains(bId) }
        XCTAssertTrue(sawB)

        _ = try await c.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .claim, create: true))
        let cSawA = await waitUntil { self.memberIds(c.pool.members).contains(aId) }
        XCTAssertTrue(cSawA)

        // When a claims b, the remaining member c sees both leave with reason "matched".
        let departures = collect(on: c, count: 2) { self.isPoolFrame($0, method: "member-left") }
        try a.pool.claim(pool: pool, target: bId)

        let frames = try require(await departures.value())
        let leftIds = frames.compactMap { $0.payloadString("memberId") }.sorted()
        XCTAssertEqual(leftIds, [aId, bId].sorted())
        for frame in frames {
            XCTAssertEqual(frame.payloadString("reason"), "matched")
        }
    }

    func testClaimMemberLeftReasonLeft() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("claim-left")
        let pool = Integration.uniquePool("claim-left")

        let a = try await Integration.makePoolClient(url: url, name: "claim-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "claim-b", project: proj)
        defer { a.disconnect(); b.disconnect() }
        let bId = try XCTUnwrap(b.clientId)

        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .claim, create: true))
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .claim, create: true))
        let sawB = await waitUntil { self.memberIds(a.pool.members).contains(bId) }
        XCTAssertTrue(sawB)

        let left = collect(on: a, count: 1) { self.isPoolFrame($0, method: "member-left") }
        try b.pool.leave(pool: pool)

        let frames = try require(await left.value())
        XCTAssertEqual(frames[0].payloadString("memberId"), bId)
        XCTAssertEqual(frames[0].payloadString("reason"), "left")
    }

    // MARK: - Mutual mode

    func testMutualPendingThenMatched() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("mutual")
        let pool = Integration.uniquePool("mutual")

        let a = try await Integration.makePoolClient(url: url, name: "mutual-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "mutual-b", project: proj)
        defer { a.disconnect(); b.disconnect() }
        let aId = try XCTUnwrap(a.clientId)
        let bId = try XCTUnwrap(b.clientId)

        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .mutual, create: true))
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .mutual, create: true))

        let aMatched = firstEvent(a.pool.matched)

        // a's claim is acknowledged as pending (fire-and-forget ack on the frame stream).
        let pending = listen(on: a) {
            $0.header.resource == "pool" && $0.header.method == "claim" && $0.header.kind == .response
        }
        try a.pool.claim(pool: pool, target: bId)
        let ack = try require(await pending.value())
        XCTAssertEqual(ack.payloadString("status"), "pending")
        XCTAssertEqual(ack.payloadString("target"), bId)

        let noEarlyMatch = await aMatched.value(timeout: SHORT_TIMEOUT)
        XCTAssertNil(noEarlyMatch, "a must not match on a one-sided claim")

        // b claims a back → both match.
        let matchA = firstEvent(a.pool.matched)
        let matchB = firstEvent(b.pool.matched)
        try b.pool.claim(pool: pool, target: aId)

        let ra = try require(await matchA.value())
        let rb = try require(await matchB.value())
        XCTAssertEqual(ra.session, rb.session)
    }

    // MARK: - Propose mode

    func testProposeAcceptFlow() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("propose")
        let pool = Integration.uniquePool("propose")

        let a = try await Integration.makePoolClient(url: url, name: "propose-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "propose-b", project: proj)
        defer { a.disconnect(); b.disconnect() }
        let aId = try XCTUnwrap(a.clientId)
        let bId = try XCTUnwrap(b.clientId)

        _ = try await a.pool.enter(pool, options: PoolEnterOptions(
            groupSize: 2, mode: .propose, attributes: ["name": AnyCodable("alice")], create: true
        ))
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .propose, create: true))

        let proposal = firstEvent(b.pool.proposals)
        try a.pool.claim(pool: pool, target: bId)

        let prop = try require(await proposal.value())
        XCTAssertEqual(prop.from, aId)
        XCTAssertEqual(prop.attributes?["name"]?.value as? String, "alice")

        let matchA = firstEvent(a.pool.matched)
        let matchB = firstEvent(b.pool.matched)
        try b.pool.accept(pool: pool, from: aId)

        let ra = try require(await matchA.value())
        let rb = try require(await matchB.value())
        XCTAssertEqual(ra.session, rb.session)
    }

    func testProposeRejectFlow() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("propose-reject")
        let pool = Integration.uniquePool("propose-reject")

        let a = try await Integration.makePoolClient(url: url, name: "propose-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "propose-b", project: proj)
        defer { a.disconnect(); b.disconnect() }
        let aId = try XCTUnwrap(a.clientId)
        let bId = try XCTUnwrap(b.clientId)

        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .propose, create: true))
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .propose, create: true))
        let sawB = await waitUntil { self.memberIds(a.pool.members).contains(bId) }
        XCTAssertTrue(sawB)

        let aMatched = firstEvent(a.pool.matched)
        let bMatched = firstEvent(b.pool.matched)

        let proposal = firstEvent(b.pool.proposals)
        let rejected = firstEvent(a.pool.claimRejected)
        try a.pool.claim(pool: pool, target: bId)
        let prop = await proposal.value()
        XCTAssertNotNil(prop, "b should receive the proposal")
        try b.pool.reject(pool: pool, from: aId)

        let rej = try require(await rejected.value())
        XCTAssertEqual(rej.target, bId)

        // Neither matched, and both remain pool members.
        let aStillUnmatched = await aMatched.value(timeout: SHORT_TIMEOUT)
        let bStillUnmatched = await bMatched.value(timeout: SHORT_TIMEOUT)
        XCTAssertNil(aStillUnmatched)
        XCTAssertNil(bStillUnmatched)
        XCTAssertTrue(memberIds(a.pool.members).contains(bId))
        XCTAssertTrue(memberIds(b.pool.members).contains(aId))
    }

    // MARK: - Delegated mode

    func testDelegatedMatchmakerAssigns() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("delegated")
        let pool = Integration.uniquePool("delegated")

        let mm = try await Integration.makePoolClient(url: url, name: "matchmaker", project: proj)
        let a = try await Integration.makePoolClient(url: url, name: "delegated-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "delegated-b", project: proj)
        defer { mm.disconnect(); a.disconnect(); b.disconnect() }
        let aId = try XCTUnwrap(a.clientId)
        let bId = try XCTUnwrap(b.clientId)

        _ = try await mm.pool.enter(pool, options: PoolEnterOptions(
            groupSize: 2, mode: .delegated, role: .matchmaker, create: true
        ))
        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .delegated, create: true))
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .delegated, create: true))

        // Only the matchmaker sees the two members join; regular members see nobody.
        let mmSawBoth = await waitUntil { self.memberIds(mm.pool.members).count == 2 }
        XCTAssertTrue(mmSawBoth)
        XCTAssertEqual(memberIds(mm.pool.members).sorted(), [aId, bId].sorted())
        XCTAssertTrue(a.pool.members.isEmpty)
        XCTAssertTrue(b.pool.members.isEmpty)

        let matchA = firstEvent(a.pool.matched)
        let matchB = firstEvent(b.pool.matched)
        let assigned = try await mm.pool.assign(pool: pool, groups: [[aId, bId]])

        // The matchmaker's assign response is the pool.assigned acknowledgement.
        let firstGroup = try XCTUnwrap(assigned.matched.first)
        XCTAssertFalse(firstGroup.session.isEmpty)
        XCTAssertTrue(firstGroup.group.contains(aId))
        XCTAssertTrue(firstGroup.group.contains(bId))

        let ra = try require(await matchA.value())
        let rb = try require(await matchB.value())
        XCTAssertEqual(ra.session, rb.session)
    }

    // MARK: - Error codes

    func testErrorNotFoundOnCreateFalse() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("err")
        let a = try await Integration.makePoolClient(url: url, name: "err", project: proj)
        defer { a.disconnect() }

        do {
            _ = try await a.pool.enter(
                Integration.uniquePool("err"),
                options: PoolEnterOptions(groupSize: 2, mode: .auto, create: false)
            )
            XCTFail("expected pool.not_found")
        } catch let error as StarfishError {
            XCTAssertEqual(error.serverCode, "pool.not_found")
        }
    }

    func testErrorNotMemberOnLeaveNeverEntered() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("err")
        let pool = Integration.uniquePool("err")

        let a = try await Integration.makePoolClient(url: url, name: "err-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "err-b", project: proj)
        defer { a.disconnect(); b.disconnect() }

        // a creates the pool so it exists; b never enters it.
        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .claim, create: true))

        let error = firstPoolErrorCode(on: b)
        try b.pool.leave(pool: pool)
        let frame = await error.value()
        XCTAssertEqual(poolErrorCode(frame), "pool.not_member")
    }

    func testErrorModeMismatchOnClaimInAuto() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("err")
        let pool = Integration.uniquePool("err")

        let a = try await Integration.makePoolClient(url: url, name: "err-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "err-b", project: proj)
        defer { a.disconnect(); b.disconnect() }
        let bId = try XCTUnwrap(b.clientId)

        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 3, mode: .auto, create: true))
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(groupSize: 3, mode: .auto, create: true))

        let error = firstPoolErrorCode(on: a)
        try a.pool.claim(pool: pool, target: bId)
        let frame = await error.value()
        XCTAssertEqual(poolErrorCode(frame), "pool.mode_mismatch")
    }

    func testErrorTargetNotFoundOnClaim() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("err")
        let pool = Integration.uniquePool("err")

        let a = try await Integration.makePoolClient(url: url, name: "err", project: proj)
        defer { a.disconnect() }

        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .claim, create: true))

        let error = firstPoolErrorCode(on: a)
        try a.pool.claim(pool: pool, target: "nonexistent-client-id")
        let frame = await error.value()
        XCTAssertEqual(poolErrorCode(frame), "pool.target_not_found")
    }

    func testErrorInvalidGroupOnAssign() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("err")
        let pool = Integration.uniquePool("err")

        let mm = try await Integration.makePoolClient(url: url, name: "matchmaker", project: proj)
        let a = try await Integration.makePoolClient(url: url, name: "err-a", project: proj)
        defer { mm.disconnect(); a.disconnect() }
        let aId = try XCTUnwrap(a.clientId)

        _ = try await mm.pool.enter(pool, options: PoolEnterOptions(
            groupSize: 2, mode: .delegated, role: .matchmaker, create: true
        ))
        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .delegated, create: true))
        let mmSawA = await waitUntil { self.memberIds(mm.pool.members).contains(aId) }
        XCTAssertTrue(mmSawA)

        do {
            _ = try await mm.pool.assign(pool: pool, groups: [[aId]])
            XCTFail("expected pool.invalid_group")
        } catch let error as StarfishError {
            XCTAssertEqual(error.serverCode, "pool.invalid_group")
        }
    }

    func testErrorRoleRequiredOnNonMatchmakerAssign() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("err")
        let pool = Integration.uniquePool("err")

        let mm = try await Integration.makePoolClient(url: url, name: "matchmaker", project: proj)
        let a = try await Integration.makePoolClient(url: url, name: "err-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "err-b", project: proj)
        defer { mm.disconnect(); a.disconnect(); b.disconnect() }
        let aId = try XCTUnwrap(a.clientId)
        let bId = try XCTUnwrap(b.clientId)

        _ = try await mm.pool.enter(pool, options: PoolEnterOptions(
            groupSize: 2, mode: .delegated, role: .matchmaker, create: true
        ))
        _ = try await a.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .delegated, create: true))
        _ = try await b.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .delegated, create: true))

        do {
            _ = try await a.pool.assign(pool: pool, groups: [[aId, bId]])
            XCTFail("expected pool.role_required")
        } catch let error as StarfishError {
            XCTAssertEqual(error.serverCode, "pool.role_required")
        }
    }

    // The protocol has no pool.already_matched: a matched member is removed from
    // the pool, so a later claim by it fails membership first. This pins that
    // observable behavior (re-claim after a match → pool.not_member).
    func testErrorReclaimAfterMatchIsNotMember() async throws {
        let url = try Integration.serverURL()
        let proj = Integration.uniqueProject("err")
        let pool = Integration.uniquePool("err")

        let a = try await Integration.makePoolClient(url: url, name: "claim-a", project: proj)
        let b = try await Integration.makePoolClient(url: url, name: "claim-b", project: proj)
        let c = try await Integration.makePoolClient(url: url, name: "claim-c", project: proj)
        defer { a.disconnect(); b.disconnect(); c.disconnect() }
        let bId = try XCTUnwrap(b.clientId)
        let cId = try XCTUnwrap(c.clientId)

        for client in [a, b, c] {
            _ = try await client.pool.enter(pool, options: PoolEnterOptions(groupSize: 2, mode: .claim, create: true))
        }
        let rosterReady = await waitUntil { self.memberIds(a.pool.members).count >= 2 }
        XCTAssertTrue(rosterReady)

        let matchA = firstEvent(a.pool.matched)
        try a.pool.claim(pool: pool, target: bId)
        let matched = await matchA.value()
        XCTAssertNotNil(matched, "a should match b")

        // a was removed from the pool on match; claiming again is not-a-member.
        let error = firstPoolErrorCode(on: a)
        try a.pool.claim(pool: pool, target: cId)
        let frame = await error.value()
        XCTAssertEqual(poolErrorCode(frame), "pool.not_member")
    }

    // MARK: - Policy-based entry (control-plane gated)

    // Policy-based matchmaking requires the control plane to provision a declared
    // Project; skipped when the server was started without a management key (every
    // server except TypeScript in the CI runner). Mirrors the Python
    // TestPoolPolicyEntry suite.
    func testPolicyEntryNamedPolicyMatchesWithNoClientConfig() async throws {
        let url = try Integration.serverURL()
        try XCTSkipUnless(Integration.hasControlPlane, "control plane not exposed")

        let project = Integration.uniqueProject("policy")
        let provisioned = await Integration.provisionProject(
            project,
            policies: [["name": "duos", "mode": "auto", "groupSize": 2, "default": true]]
        )
        XCTAssertTrue(provisioned, "failed to provision policy Project via control plane")

        let a = Integration.makeClient(url: url, name: "policy-a", project: project)
        let b = Integration.makeClient(url: url, name: "policy-b", project: project)
        defer { a.disconnect(); b.disconnect() }

        // Connect declaring the Project so the server resolves the declared policy.
        _ = try await a.connect(project: project)
        _ = try await b.connect(project: project)

        let matchA = firstEvent(a.pool.matched)
        let matchB = firstEvent(b.pool.matched)

        // Policy-based entry: the client names the declared "duos" policy and
        // supplies no config — the policy owns mode/groupSize (auto, 2), so the
        // second entrant triggers the match.
        _ = try await a.pool.enter(PoolPolicyEnterOptions(policy: "duos"))
        _ = try await b.pool.enter(PoolPolicyEnterOptions(policy: "duos"))

        let ra = try require(await matchA.value())
        let rb = try require(await matchB.value())

        // The pool name is server-assigned for a policy entry; both land in one
        // server-minted session.
        XCTAssertFalse(ra.pool.isEmpty)
        XCTAssertFalse(ra.session.isEmpty)
        XCTAssertEqual(ra.session, rb.session)
    }
}
