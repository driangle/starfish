import XCTest
@testable import StarfishClient

/// Unit tests for the inbound media plane: surfacing remote tracks, tagging from
/// media.map (before or after the track), retagging, and streamended on peer
/// disconnect. Mirrors the Go SDK's media_receiver_test.go.
final class MediaReceiverTests: XCTestCase {

    // Builds a media.map frame shaped like one decoded off the wire: the payload's
    // `tracks` is a plain `[[String: Any]]`, matching `decodeFrame`'s output.
    private func mediaMap(from: String, tracks: [[String: Any]]) -> StarfishFrame {
        StarfishFrame(
            header: StarfishHeader(id: "m", resource: "media", method: "map", kind: .event, from: from),
            payload: ["tracks": AnyCodable(tracks)]
        )
    }

    func testSurfacesTrackViaOnStream() {
        let r = MediaReceiver()
        let got = Collected<RemoteStream>()
        _ = r.onStream { got.append($0) }

        r.handleRemoteTrack(peerId: "peer-a", track: FakeRemoteTrack(id: "t1", kind: "audio"))

        XCTAssertEqual(got.count, 1)
        XCTAssertEqual(got.first?.peerId, "peer-a")
        XCTAssertEqual(got.first?.track.id, "t1")
        XCTAssertEqual(got.first?.track.kind, "audio")
        // Session-scope track carries no topic.
        XCTAssertNil(got.first?.topic)
    }

    func testTagsFromEarlierMediaMap() {
        let r = MediaReceiver()
        // media.map arrives before the track (eventual consistency).
        r.handleMediaMap(mediaMap(from: "peer-a", tracks: [["trackId": "t1", "topic": "stage"]]))

        let got = Collected<RemoteStream>()
        _ = r.onStream { got.append($0) }
        r.handleRemoteTrack(peerId: "peer-a", track: FakeRemoteTrack(id: "t1", kind: "video"))

        XCTAssertEqual(got.count, 1)
        XCTAssertEqual(got.first?.topic, "stage")
    }

    func testRetagsExistingStreamOnLaterMediaMap() {
        let r = MediaReceiver()
        let emissions = Collected<RemoteStream>()
        _ = r.onStream { emissions.append($0) }

        // Track arrives first, untagged.
        r.handleRemoteTrack(peerId: "peer-a", track: FakeRemoteTrack(id: "t1"))
        // Then media.map assigns a topic.
        r.handleMediaMap(mediaMap(from: "peer-a", tracks: [["trackId": "t1", "topic": "stage"]]))

        XCTAssertEqual(emissions.count, 2)
        XCTAssertEqual(emissions.values[1].topic, "stage")

        let streams = r.remoteStreams()
        XCTAssertEqual(streams.count, 1)
        XCTAssertEqual(streams.first?.topic, "stage")
    }

    func testEmitsStreamEndedOnPeerDisconnect() {
        let r = MediaReceiver()
        r.handleRemoteTrack(peerId: "peer-a", track: FakeRemoteTrack(id: "t1"))
        r.handleRemoteTrack(peerId: "peer-b", track: FakeRemoteTrack(id: "t2"))

        let ended = Collected<RemoteStream>()
        _ = r.onStreamEnded { ended.append($0) }

        r.onPeerDisconnected("peer-a")

        XCTAssertEqual(ended.count, 1)
        XCTAssertEqual(ended.first?.peerId, "peer-a")
        let remaining = r.remoteStreams()
        XCTAssertEqual(remaining.count, 1)
        XCTAssertEqual(remaining.first?.peerId, "peer-b")
    }

    func testIgnoresDuplicateTrack() {
        let r = MediaReceiver()
        let got = Collected<RemoteStream>()
        _ = r.onStream { got.append($0) }

        let track = FakeRemoteTrack(id: "t1")
        r.handleRemoteTrack(peerId: "peer-a", track: track)
        r.handleRemoteTrack(peerId: "peer-a", track: track)

        XCTAssertEqual(got.count, 1)
    }

    func testStreamsReplaysExistingThenYieldsNew() async {
        let r = MediaReceiver()
        r.handleRemoteTrack(peerId: "peer-a", track: FakeRemoteTrack(id: "t1"))

        var iterator = r.streams().makeAsyncIterator()
        let first = await iterator.next()
        XCTAssertEqual(first?.track.id, "t1")

        r.handleRemoteTrack(peerId: "peer-b", track: FakeRemoteTrack(id: "t2"))
        let second = await iterator.next()
        XCTAssertEqual(second?.track.id, "t2")
    }

    func testRemoteStreamsPublisherReflectsSnapshot() {
        let r = MediaReceiver()
        XCTAssertTrue(r.remote$.value.isEmpty)

        r.handleRemoteTrack(peerId: "peer-a", track: FakeRemoteTrack(id: "t1"))
        XCTAssertEqual(r.remote$.value.count, 1)

        r.onPeerDisconnected("peer-a")
        XCTAssertTrue(r.remote$.value.isEmpty)
    }
}
