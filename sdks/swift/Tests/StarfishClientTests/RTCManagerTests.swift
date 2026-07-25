import XCTest
@testable import StarfishClient

/// Exercises RTC connection lifecycle, peer state, and data-channel sends.
final class RTCManagerTests: XCTestCase {

    // MARK: - Connect

    func testConnectSendsSignalsAndCreatesChannels() throws {
        let (manager, sink, factory) = makeTestRTCManager()

        try manager.connect(peerId: "B")

        XCTAssertEqual(sink.byMethod("connect").count, 1)
        XCTAssertEqual(sink.byMethod("connect").first?.header.kind, .request)
        XCTAssertEqual(sink.byMethod("offer").count, 1)
        XCTAssertEqual(sink.byMethod("offer").first?.payloadString("sdp"), "mock-offer-sdp")

        let entry = try XCTUnwrap(manager.getPeer("B"))
        XCTAssertEqual(entry.channels.count, 3)
        XCTAssertEqual(Set(entry.channels.keys), [RTCChannel.control, RTCChannel.stream, RTCChannel.state])
        XCTAssertTrue(entry.isInitiator)
        XCTAssertEqual(factory.created.count, 1)
    }

    func testConnectIsIdempotent() throws {
        let (manager, sink, factory) = makeTestRTCManager()
        try manager.connect(peerId: "B")
        try manager.connect(peerId: "B")
        XCTAssertEqual(factory.created.count, 1)
        XCTAssertEqual(sink.byMethod("offer").count, 1)
    }

    func testConnectWithoutSessionThrows() {
        let manager = RTCManager(
            idGen: FrameIDGenerator(),
            session: { nil },
            options: RTCOptions(factory: FakeFactory().make),
            sendFrame: { _ in }
        )
        XCTAssertThrowsError(try manager.connect(peerId: "B")) { error in
            XCTAssertEqual((error as? StarfishError)?.code, .noSession)
        }
    }

    func testConnectWithoutBackendThrows() {
        let manager = RTCManager(
            idGen: FrameIDGenerator(),
            session: { "s" },
            options: RTCOptions(),
            sendFrame: { _ in }
        )
        XCTAssertThrowsError(try manager.connect(peerId: "B")) { error in
            XCTAssertEqual((error as? StarfishError)?.code, .rtcNotEnabled)
        }
    }

    // MARK: - Peer state

    func testConnectionStateChangeMarksPeerConnected() throws {
        let (manager, sink, factory) = makeTestRTCManager()
        try manager.connect(peerId: "B")

        XCTAssertFalse(manager.isPeerConnected("B"))
        factory[0].triggerState("connected")

        XCTAssertTrue(manager.isPeerConnected("B"))
        XCTAssertEqual(manager.getConnectedPeerIds(), ["B"])
        XCTAssertEqual(sink.byMethod("connected").count, 1)
    }

    func testConnectionFailedRemovesPeer() throws {
        let (manager, sink, factory) = makeTestRTCManager()
        try manager.connect(peerId: "B")
        factory[0].triggerState("failed")

        XCTAssertNil(manager.getPeer("B"))
        XCTAssertTrue(factory[0].closed)
        XCTAssertEqual(sink.byMethod("disconnected").count, 1)
    }

    func testOnPeersChangeFires() throws {
        let (manager, _, factory) = makeTestRTCManager()
        let states = Collected<[RTCPeerInfo]>()
        manager.onPeersChange { states.append($0) }

        try manager.connect(peerId: "B")
        factory[0].triggerState("connected")

        let last = states.values.last
        XCTAssertEqual(last?.first?.peerId, "B")
        XCTAssertEqual(last?.first?.state, .connected)
    }

    // MARK: - Disconnect / closeAll

    func testDisconnectNotifiesAndCloses() throws {
        let (manager, sink, factory) = makeTestRTCManager()
        try manager.connect(peerId: "B")

        manager.disconnect(peerId: "B")

        XCTAssertNil(manager.getPeer("B"))
        XCTAssertTrue(factory[0].closed)
        XCTAssertEqual(sink.byMethod("disconnected").first?.payloadString("reason"), "local_close")
    }

    func testCloseAllTearsDownEveryPeer() throws {
        let (manager, _, factory) = makeTestRTCManager()
        try manager.connect(peerId: "B")
        try manager.connect(peerId: "C")

        manager.closeAll()

        XCTAssertNil(manager.getPeer("B"))
        XCTAssertNil(manager.getPeer("C"))
        XCTAssertTrue(factory.created.allSatisfy { $0.closed })
    }

    // MARK: - Send

    func testSendWritesToControlChannel() throws {
        let (manager, _, factory) = makeTestRTCManager()
        try manager.connect(peerId: "B")

        try manager.send(peerId: "B", channel: RTCChannel.control, payload: ["data": AnyCodable("hi")])

        let control = try XCTUnwrap(factory[0].createdChannels.first { $0.label == RTCChannel.control })
        XCTAssertEqual(control.sent.count, 1)
        let frame = try decodeFrame(String(data: control.sent[0], encoding: .utf8)!)
        XCTAssertEqual(frame.header.method, "send")
        XCTAssertEqual(frame.header.to, .single("B"))
    }

    func testSendToUnknownPeerThrows() {
        let (manager, _, _) = makeTestRTCManager()
        XCTAssertThrowsError(try manager.send(peerId: "ghost", channel: RTCChannel.control, payload: [:])) { error in
            XCTAssertEqual((error as? StarfishError)?.code, .rtcNoPeer)
        }
    }

    func testSendOversizePayloadThrows() throws {
        let (manager, _, _) = makeTestRTCManager()
        try manager.connect(peerId: "B")
        let big = String(repeating: "x", count: Limits.maxRTCControlSize + 100)

        XCTAssertThrowsError(try manager.send(peerId: "B", channel: RTCChannel.control, payload: ["data": AnyCodable(big)])) { error in
            XCTAssertEqual((error as? StarfishError)?.code, .payloadTooLarge)
        }
    }
}
