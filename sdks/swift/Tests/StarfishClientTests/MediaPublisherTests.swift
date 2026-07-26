import XCTest
@testable import StarfishClient

/// Unit tests for the outbound media plane: scope resolution, per-peer track
/// attachment, renegotiation, and the media.map tag. Mirrors the Go SDK's
/// media_publisher_test.go, driven over the fake RTC backend.
final class MediaPublisherTests: XCTestCase {

    /// Builds a publisher over a fake-backed RTCManager. The returned sink
    /// captures WS frames (offers, topic register); media.map frames land on the
    /// peers' fake data channels.
    private func makePublisher(session: String = "s") -> (MediaPublisher, RTCManager, FakeSignalSink, FakeFactory) {
        let (manager, sink, factory) = makeTestRTCManager(session: session)
        let publisher = MediaPublisher(
            rtc: manager,
            session: { session },
            clientId: { "self" },
            idGen: FrameIDGenerator(),
            sendFrame: { try sink.send($0) }
        )
        return (publisher, manager, sink, factory)
    }

    /// Connects a peer and drives it to the connected state, returning its pc.
    @discardableResult
    private func connectPeer(_ manager: RTCManager, _ factory: FakeFactory, _ peerId: String) throws -> FakePeerConnection {
        let before = factory.created.count
        try manager.connect(peerId: peerId)
        let pc = factory[before]
        pc.triggerState("connected")
        return pc
    }

    private func controlChannel(_ pc: FakePeerConnection) -> FakeDataChannel? {
        pc.createdChannels.first { $0.label == RTCChannel.control }
    }

    private func topicFrames(_ sink: FakeSignalSink, _ method: String) -> [StarfishFrame] {
        sink.frames.filter { $0.header.resource == "topic" && $0.header.method == method }
    }

    // MARK: - Scope resolution

    func testResolveScope() {
        XCTAssertEqual(resolveScope(nil).kind, .session)
        XCTAssertEqual(resolveScope(ShareOptions()).kind, .session)

        let audience = resolveScope(ShareOptions(to: ["a"]))
        XCTAssertEqual(audience.kind, .audience)
        XCTAssertEqual(audience.to, ["a"])

        // Topic takes precedence over `to`.
        let topic = resolveScope(ShareOptions(to: ["a"], topic: "x"))
        XCTAssertEqual(topic.kind, .topic)
        XCTAssertEqual(topic.topic, "x")
    }

    // MARK: - Share

    func testShareSessionScopeAppliesToConnectedPeers() throws {
        let (publisher, manager, sink, factory) = makePublisher()
        let pc = try connectPeer(manager, factory, "peer-a")

        let offersBefore = sink.byMethod("offer").count
        let pub = publisher.share(track: FakeLocalTrack(id: "track-1"), scope: ResolvedScope(kind: .session))

        XCTAssertEqual(pc.addedTracks.count, 1)
        XCTAssertEqual(pc.addedTracks.first?.id, "track-1")
        // A renegotiation offer follows the track add.
        XCTAssertEqual(sink.byMethod("offer").count, offersBefore + 1)
        // media.map is sent over the control channel.
        XCTAssertEqual(controlChannel(pc)?.sent.isEmpty, false)
        XCTAssertFalse(pub.id.isEmpty)
    }

    func testShareSessionScopeAppliesToLateJoiningPeer() throws {
        let (publisher, manager, _, factory) = makePublisher()

        publisher.share(track: FakeLocalTrack(id: "track-1"), scope: ResolvedScope(kind: .session)) // no peers yet

        let pc = try connectPeer(manager, factory, "peer-a")
        publisher.onPeerConnected("peer-a")

        XCTAssertEqual(pc.addedTracks.count, 1)
    }

    func testShareAudienceScopeTargetsOnlyListedPeers() throws {
        let (publisher, manager, _, factory) = makePublisher()
        let pcA = try connectPeer(manager, factory, "peer-a")
        let pcB = try connectPeer(manager, factory, "peer-b")

        publisher.share(track: FakeLocalTrack(id: "t"), scope: ResolvedScope(kind: .audience, to: ["peer-a"]))

        XCTAssertEqual(pcA.addedTracks.count, 1)
        XCTAssertEqual(pcB.addedTracks.count, 0)
    }

    func testShareAudienceOpensConnectionToUnconnectedPeer() throws {
        let (publisher, manager, sink, _) = makePublisher()

        publisher.share(track: FakeLocalTrack(id: "t"), scope: ResolvedScope(kind: .audience, to: ["peer-c"]))

        XCTAssertTrue(manager.hasPeer("peer-c"))
        XCTAssertEqual(sink.byMethod("connect").count, 1)
    }

    func testShareTopicScopeResolvesSubscribers() throws {
        let (publisher, manager, sink, factory) = makePublisher()
        let pc = try connectPeer(manager, factory, "peer-a")

        publisher.share(track: FakeLocalTrack(id: "t"), scope: ResolvedScope(kind: .topic, topic: "stage"))
        // No subscribers known yet → not applied, but publisher interest registered.
        XCTAssertEqual(pc.addedTracks.count, 0)
        XCTAssertEqual(topicFrames(sink, "register").count, 1)

        publisher.setTopicSubscribers("stage", ["peer-a"])
        XCTAssertEqual(pc.addedTracks.count, 1)

        // Subscriber leaves → track is removed.
        publisher.setTopicSubscribers("stage", [])
        XCTAssertEqual(pc.removedSenders.count, 1)
    }

    // MARK: - Publication operations

    func testPublicationSetEnabledMutesAndUnmutes() throws {
        let (publisher, manager, _, factory) = makePublisher()
        let pc = try connectPeer(manager, factory, "peer-a")
        let pub = publisher.share(track: FakeLocalTrack(id: "t"), scope: ResolvedScope(kind: .session))

        let sender = try XCTUnwrap(pc.lastSender)

        pub.setEnabled(false)
        XCTAssertNil(sender.track)
        pub.setEnabled(true)
        XCTAssertEqual(sender.track?.id, "t")
    }

    func testPublicationReplaceTrack() throws {
        let (publisher, manager, _, factory) = makePublisher()
        let pc = try connectPeer(manager, factory, "peer-a")
        let pub = publisher.share(track: FakeLocalTrack(id: "old"), scope: ResolvedScope(kind: .session))
        let sender = try XCTUnwrap(pc.lastSender)

        try pub.replaceTrack(FakeLocalTrack(id: "new"))
        XCTAssertEqual(sender.track?.id, "new")
    }

    func testPublicationStopDetachesAndRenegotiates() throws {
        let (publisher, manager, sink, factory) = makePublisher()
        let pc = try connectPeer(manager, factory, "peer-a")
        let pub = publisher.share(track: FakeLocalTrack(id: "t"), scope: ResolvedScope(kind: .session))

        let offersBefore = sink.byMethod("offer").count
        pub.stop()

        XCTAssertEqual(pc.removedSenders.count, 1)
        XCTAssertEqual(sink.byMethod("offer").count, offersBefore + 1)
    }

    // MARK: - media.map

    func testMediaMapCarriesTrackAndTopic() throws {
        let (publisher, manager, _, factory) = makePublisher()
        let pc = try connectPeer(manager, factory, "peer-a")
        publisher.setTopicSubscribers("stage", ["peer-a"])

        publisher.share(track: FakeLocalTrack(id: "track-9"), scope: ResolvedScope(kind: .topic, topic: "stage"))

        let ctrl = try XCTUnwrap(controlChannel(pc))
        let raw = try XCTUnwrap(ctrl.sent.last)
        let frame = try decodeFrame(String(decoding: raw, as: UTF8.self))
        XCTAssertEqual(frame.header.resource, "media")
        XCTAssertEqual(frame.header.method, "map")

        let tracks = try XCTUnwrap(frame.payloadValue("tracks") as? [Any])
        XCTAssertEqual(tracks.count, 1)
        let entry = try XCTUnwrap(tracks.first as? [String: Any])
        XCTAssertEqual(entry["trackId"] as? String, "track-9")
        XCTAssertEqual(entry["topic"] as? String, "stage")
    }
}
