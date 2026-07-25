import XCTest
@testable import StarfishClient

/// Exercises the inbound RTC signaling state machine and perfect-negotiation
/// glare handling using a fake peer connection.
final class RTCSignalingTests: XCTestCase {

    private func icePayload(_ candidate: String) -> [String: AnyCodable] {
        ["candidate": AnyCodable(["candidate": candidate] as [String: Any])]
    }

    // MARK: - Happy path

    func testOfferCreatesAnswererAndSendsAnswer() {
        let (manager, sink, factory) = makeTestRTCManager()

        manager.handleSignal(rtcEvent(method: "offer", from: "A", payload: ["sdp": AnyCodable("offer-sdp")]))

        let pc = factory[0]
        XCTAssertEqual(pc.remoteDescs.first?.type, "offer")
        XCTAssertEqual(pc.remoteDescs.first?.sdp, "offer-sdp")

        let answers = sink.byMethod("answer")
        XCTAssertEqual(answers.count, 1)
        XCTAssertEqual(answers[0].header.to, .single("A"))
        XCTAssertEqual(answers[0].payloadString("sdp"), "mock-answer-sdp")
    }

    func testAnswerAppliedOnInitiator() throws {
        let (manager, _, factory) = makeTestRTCManager()
        try manager.connect(peerId: "B")

        manager.handleSignal(rtcEvent(method: "answer", from: "B", payload: ["sdp": AnyCodable("answer-sdp")]))

        let pc = factory[0]
        XCTAssertTrue(pc.remoteDescs.contains { $0.type == "answer" && $0.sdp == "answer-sdp" })
    }

    // MARK: - ICE buffering

    func testICEBeforeRemoteIsBufferedThenFlushed() {
        let (manager, _, factory) = makeTestRTCManager()

        // A peer exists (from connect) but no remote description yet.
        manager.handleSignal(rtcEvent(method: "connect", from: "A"))
        manager.handleSignal(rtcEvent(method: "ice", from: "A", payload: icePayload("cand-1")))

        let pc = factory[0]
        XCTAssertTrue(pc.iceCandidates.isEmpty, "candidate should be buffered until remote is set")
        XCTAssertEqual(manager.getPeer("A")?.pendingCandidates.count, 1)

        // Offer applies the remote description and flushes buffered candidates.
        manager.handleSignal(rtcEvent(method: "offer", from: "A", payload: ["sdp": AnyCodable("offer-sdp")]))

        XCTAssertEqual(pc.iceCandidates.count, 1)
        XCTAssertEqual(pc.iceCandidates.first?.candidate, "cand-1")
        XCTAssertEqual(manager.getPeer("A")?.pendingCandidates.count, 0)
    }

    func testICEForUnknownPeerIsDropped() {
        let (manager, _, factory) = makeTestRTCManager()
        manager.handleSignal(rtcEvent(method: "ice", from: "ghost", payload: icePayload("cand")))
        XCTAssertTrue(factory.created.isEmpty)
    }

    // MARK: - Glare

    func testImpolitePeerIgnoresGlaringOffer() throws {
        let (manager, sink, factory) = makeTestRTCManager()
        // Connecting makes this peer the impolite initiator.
        try manager.connect(peerId: "B")
        let pc = factory[0]
        // Simulate an outstanding local offer (mid-negotiation).
        pc.signalingState = "have-local-offer"

        let remoteBefore = pc.remoteDescs.count
        let answersBefore = sink.byMethod("answer").count

        manager.handleSignal(rtcEvent(method: "offer", from: "B", payload: ["sdp": AnyCodable("glare")]))

        XCTAssertEqual(pc.remoteDescs.count, remoteBefore, "impolite peer must ignore the glaring offer")
        XCTAssertEqual(sink.byMethod("answer").count, answersBefore)
        XCTAssertTrue(manager.getPeer("B")?.neg.ignoreOffer ?? false)
    }

    func testPolitePeerRollsBackOnGlare() {
        let (manager, sink, factory) = makeTestRTCManager()
        // Inbound offer makes this peer a polite answerer.
        manager.handleSignal(rtcEvent(method: "offer", from: "A", payload: ["sdp": AnyCodable("offer-1")]))
        let pc = factory[0]

        // Simulate the polite peer mid-negotiation, then a glaring offer arrives.
        let entry = manager.getPeer("A")!
        entry.neg.makingOffer = true
        pc.signalingState = "have-local-offer"

        let answersBefore = sink.byMethod("answer").count
        manager.handleSignal(rtcEvent(method: "offer", from: "A", payload: ["sdp": AnyCodable("offer-2")]))

        XCTAssertTrue(pc.localDescs.contains { $0.type == "rollback" }, "polite peer should roll back")
        XCTAssertTrue(pc.remoteDescs.contains { $0.sdp == "offer-2" }, "polite peer accepts the incoming offer")
        XCTAssertEqual(sink.byMethod("answer").count, answersBefore + 1)
    }
}
