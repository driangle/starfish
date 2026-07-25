import XCTest
@testable import StarfishClient

/// Wires two RTC managers together over a loopback fake backend and verifies a
/// full connection handshake plus data-channel frame exchange in both directions.
final class RTCIntegrationTests: XCTestCase {

    /// Holds a manager so the two peers' signaling relays can reference each
    /// other despite the construction-order cycle.
    private final class ManagerRef: @unchecked Sendable {
        var manager: RTCManager!
    }

    func testTwoPeersConnectAndExchangeFrames() throws {
        let refA = ManagerRef()
        let refB = ManagerRef()
        let facA = FakeFactory()
        let facB = FakeFactory()

        // Each manager relays its signaling to the other's handler, tagging the
        // sender id the receiver reads as the peer id.
        refA.manager = RTCManager(
            idGen: FrameIDGenerator(),
            session: { "session" },
            options: RTCOptions(factory: facA.make),
            sendFrame: { frame in
                var relayed = frame
                relayed.header.from = "A"
                refB.manager.handleSignal(relayed)
            }
        )
        refB.manager = RTCManager(
            idGen: FrameIDGenerator(),
            session: { "session" },
            options: RTCOptions(factory: facB.make),
            sendFrame: { frame in
                var relayed = frame
                relayed.header.from = "B"
                refA.manager.handleSignal(relayed)
            }
        )

        let receivedByA = Collected<StarfishFrame>()
        let receivedByB = Collected<StarfishFrame>()
        refA.manager.onFrame = { receivedByA.append($0) }
        refB.manager.onFrame = { receivedByB.append($0) }

        // A initiates. Signaling (connect/offer/answer) flows synchronously.
        try refA.manager.connect(peerId: "B")

        let pcA = try XCTUnwrap(facA.first)
        let pcB = try XCTUnwrap(facB.first)

        // Simulate the answerer receiving A's data channels (real WebRTC fires
        // onDataChannel), linking each pair for loopback delivery.
        for channel in pcA.createdChannels {
            let counterpart = FakeDataChannel(label: channel.label)
            channel.peer = counterpart
            counterpart.peer = channel
            pcB.triggerDataChannel(counterpart)
        }

        // Both sides reach the connected state.
        pcA.triggerState("connected")
        pcB.triggerState("connected")

        XCTAssertTrue(refA.manager.isPeerConnected("B"))
        XCTAssertTrue(refB.manager.isPeerConnected("A"))

        // A -> B over the control channel.
        try refA.manager.send(peerId: "B", channel: RTCChannel.control, payload: ["data": AnyCodable("hello-from-a")])
        XCTAssertEqual(receivedByB.count, 1)
        let atB = try XCTUnwrap(receivedByB.first)
        XCTAssertEqual(atB.header.method, "send")
        XCTAssertEqual(atB.header.transport, .rtc)
        XCTAssertEqual(atB.payloadValue("data") as? String, "hello-from-a")

        // B -> A over the control channel.
        try refB.manager.send(peerId: "A", channel: RTCChannel.control, payload: ["data": AnyCodable("hello-from-b")])
        XCTAssertEqual(receivedByA.count, 1)
        XCTAssertEqual(receivedByA.first?.payloadValue("data") as? String, "hello-from-b")
    }
}
