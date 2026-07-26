import XCTest
@testable import StarfishClient

/// Wires two RTC managers together over a loopback fake backend and drives a full
/// media exchange: one peer shares a track, the renegotiation offer flows over the
/// rtc signaling frames, the media.map tag travels over the control channel, and
/// the other peer surfaces the inbound track as a RemoteStream. Mirrors the Go
/// SDK's integration/media_test.go, adapted to the fake backend (the Swift SDK
/// has no real WebRTC stack in-tree).
final class MediaIntegrationTests: XCTestCase {

    private final class ManagerRef: @unchecked Sendable {
        var manager: RTCManager!
    }

    /// Builds two loopback-connected managers plus a receiver and publisher wired
    /// to each side, and returns the fake peer connections once both are connected.
    private func makeConnectedPair() throws -> (
        managerA: RTCManager, managerB: RTCManager,
        pcA: FakePeerConnection, pcB: FakePeerConnection,
        receiverB: MediaReceiver, publisherA: MediaPublisher,
        sinkA: FakeSignalSink
    ) {
        let refA = ManagerRef(), refB = ManagerRef()
        let facA = FakeFactory(), facB = FakeFactory()
        let sinkA = FakeSignalSink()

        refA.manager = RTCManager(
            idGen: FrameIDGenerator(),
            session: { "session" },
            options: RTCOptions(factory: facA.make),
            sendFrame: { frame in
                try sinkA.send(frame)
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

        // B surfaces inbound tracks through a receiver, and routes media.map frames
        // (delivered over its control channel) to it.
        let receiverB = MediaReceiver()
        refB.manager.onRemoteTrack = { peerId, track in
            receiverB.handleRemoteTrack(peerId: peerId, track: track)
        }
        refB.manager.onFrame = { frame in
            if frame.header.resource == "media", frame.header.method == "map" {
                receiverB.handleMediaMap(frame)
            }
        }

        // A initiates. Signaling flows synchronously over the relay.
        try refA.manager.connect(peerId: "B")
        let pcA = try XCTUnwrap(facA.first)
        let pcB = try XCTUnwrap(facB.first)

        // Link the data channels for loopback delivery (real WebRTC fires
        // onDataChannel on the answerer).
        for channel in pcA.createdChannels {
            let counterpart = FakeDataChannel(label: channel.label)
            channel.peer = counterpart
            counterpart.peer = channel
            pcB.triggerDataChannel(counterpart)
        }

        pcA.triggerState("connected")
        pcB.triggerState("connected")

        let publisherA = MediaPublisher(
            rtc: refA.manager,
            session: { "session" },
            clientId: { "A" },
            idGen: FrameIDGenerator(),
            sendFrame: { try sinkA.send($0) }
        )

        return (refA.manager, refB.manager, pcA, pcB, receiverB, publisherA, sinkA)
    }

    func testTwoPeersExchangeSessionTrack() throws {
        let pair = try makeConnectedPair()

        let received = Collected<RemoteStream>()
        _ = pair.receiverB.onStream { received.append($0) }

        let offersBefore = pair.sinkA.byMethod("offer").count
        _ = pair.publisherA.share(track: FakeLocalTrack(id: "cam"), scope: ResolvedScope(kind: .session))

        // The track was attached to A's connection and a renegotiation offer flowed.
        XCTAssertEqual(pair.pcA.addedTracks.map(\.id), ["cam"])
        XCTAssertEqual(pair.sinkA.byMethod("offer").count, offersBefore + 1)

        // Simulate B's connection firing onTrack with the shared track (the fake
        // backend does not translate SDP to media). The media.map already arrived
        // over the control channel, so B tags and surfaces it.
        pair.pcB.triggerTrack(FakeRemoteTrack(id: "cam", kind: "audio"))

        XCTAssertEqual(received.count, 1)
        let stream = try XCTUnwrap(received.first)
        XCTAssertEqual(stream.peerId, "A")
        XCTAssertEqual(stream.track.id, "cam")
        // Session scope carries no media topic.
        XCTAssertNil(stream.topic)
    }

    func testTwoPeersExchangeTopicTrackTagged() throws {
        let pair = try makeConnectedPair()

        let received = Collected<RemoteStream>()
        _ = pair.receiverB.onStream { received.append($0) }

        // B is a subscriber of the media topic.
        pair.publisherA.setTopicSubscribers("stage", ["B"])
        _ = pair.publisherA.share(track: FakeLocalTrack(id: "stage-cam"), scope: ResolvedScope(kind: .topic, topic: "stage"))

        XCTAssertEqual(pair.pcA.addedTracks.map(\.id), ["stage-cam"])

        pair.pcB.triggerTrack(FakeRemoteTrack(id: "stage-cam", kind: "video"))

        XCTAssertEqual(received.count, 1)
        let stream = try XCTUnwrap(received.first)
        // The inbound track is tagged with the media topic from media.map.
        XCTAssertEqual(stream.topic, "stage")
        XCTAssertEqual(stream.track.kind, "video")
    }
}
