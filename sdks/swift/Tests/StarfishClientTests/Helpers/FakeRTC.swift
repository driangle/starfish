import Foundation
@testable import StarfishClient

// Fake WebRTC backend for exercising the RTC data plane without a real WebRTC
// stack. Mirrors the Go SDK's rtc_helpers_test.go.

/// A `DataChannelLike` test double. Sends deliver to a linked `peer` channel so
/// two managers can exchange frames over a loopback.
final class FakeDataChannel: DataChannelLike, @unchecked Sendable {
    let label: String
    var readyState: String
    private(set) var sent: [Data] = []
    private(set) var closed = false

    /// The counterpart channel on the peer connection; sends deliver to it.
    weak var peer: FakeDataChannel?

    private var _onOpen: (() -> Void)?
    private var _onClose: (() -> Void)?
    private var _onMessage: ((Data) -> Void)?

    init(label: String, readyState: String = "open") {
        self.label = label
        self.readyState = readyState
    }

    func send(_ data: Data) throws {
        sent.append(data)
        peer?.receive(data)
    }

    func close() { closed = true }
    func onOpen(_ handler: @escaping () -> Void) { _onOpen = handler }
    func onClose(_ handler: @escaping () -> Void) { _onClose = handler }
    func onMessage(_ handler: @escaping (Data) -> Void) { _onMessage = handler }

    // Test drivers.
    func receive(_ data: Data) { _onMessage?(data) }
    func triggerOpen() { _onOpen?() }
    func triggerClose() { _onClose?() }
}

/// A `PeerConnectionLike` test double that records calls and lets tests drive
/// lifecycle callbacks.
final class FakePeerConnection: PeerConnectionLike, @unchecked Sendable {
    var signalingState: String
    var connectionState: String = "new"
    private var localDesc: SessionDescription?
    private(set) var localDescs: [SessionDescription] = []
    private(set) var remoteDescs: [SessionDescription] = []
    private(set) var iceCandidates: [ICECandidateInit] = []
    private(set) var createdChannels: [FakeDataChannel] = []
    private(set) var closed = false
    let iceServers: [ICEServer]

    private var _onICE: ((ICECandidateInit?) -> Void)?
    private var _onDC: ((DataChannelLike) -> Void)?
    private var _onState: ((String) -> Void)?

    init(signalingState: String = "stable", iceServers: [ICEServer] = []) {
        self.signalingState = signalingState
        self.iceServers = iceServers
    }

    func createOffer() throws -> SessionDescription { SessionDescription(type: "offer", sdp: "mock-offer-sdp") }
    func createAnswer() throws -> SessionDescription { SessionDescription(type: "answer", sdp: "mock-answer-sdp") }

    func setLocalDescription(_ description: SessionDescription) throws {
        localDescs.append(description)
        localDesc = description
    }

    func setRemoteDescription(_ description: SessionDescription) throws {
        remoteDescs.append(description)
    }

    func addICECandidate(_ candidate: ICECandidateInit) throws {
        iceCandidates.append(candidate)
    }

    func createDataChannel(label: String, options: DataChannelInit) throws -> DataChannelLike {
        let dc = FakeDataChannel(label: label)
        createdChannels.append(dc)
        return dc
    }

    func localDescription() -> SessionDescription? { localDesc }
    func close() { closed = true }
    func onICECandidate(_ handler: @escaping (ICECandidateInit?) -> Void) { _onICE = handler }
    func onDataChannel(_ handler: @escaping (DataChannelLike) -> Void) { _onDC = handler }
    func onConnectionStateChange(_ handler: @escaping (String) -> Void) { _onState = handler }

    // Test drivers.
    func triggerICE(_ candidate: ICECandidateInit?) { _onICE?(candidate) }
    func triggerDataChannel(_ dc: DataChannelLike) { _onDC?(dc) }
    func triggerState(_ state: String) {
        connectionState = state
        _onState?(state)
    }
}

/// A factory that records the peer connections it builds.
final class FakeFactory: @unchecked Sendable {
    private(set) var created: [FakePeerConnection] = []
    private let lock = NSLock()

    func make(_ iceServers: [ICEServer]) throws -> PeerConnectionLike {
        let pc = FakePeerConnection(iceServers: iceServers)
        lock.lock()
        created.append(pc)
        lock.unlock()
        return pc
    }

    var first: FakePeerConnection? { created.first }
    subscript(_ index: Int) -> FakePeerConnection { created[index] }
}

/// Records signaling frames the manager writes to the WebSocket.
final class FakeSignalSink: @unchecked Sendable {
    private(set) var frames: [StarfishFrame] = []
    private let lock = NSLock()

    func send(_ frame: StarfishFrame) throws {
        lock.lock()
        frames.append(frame)
        lock.unlock()
    }

    func byMethod(_ method: String) -> [StarfishFrame] {
        frames.filter { $0.header.resource == "rtc" && $0.header.method == method }
    }
}

/// Builds an `RTCManager` backed by fakes for a session.
func makeTestRTCManager(session: String = "test-session") -> (RTCManager, FakeSignalSink, FakeFactory) {
    let sink = FakeSignalSink()
    let factory = FakeFactory()
    let manager = RTCManager(
        idGen: FrameIDGenerator(),
        session: { session },
        options: RTCOptions(factory: factory.make),
        sendFrame: { try sink.send($0) }
    )
    return (manager, sink, factory)
}

/// Builds an inbound `rtc/*` event frame from a peer.
func rtcEvent(method: String, from: String, payload: [String: AnyCodable]? = nil) -> StarfishFrame {
    StarfishFrame(
        header: StarfishHeader(
            id: "sig",
            resource: "rtc",
            method: method,
            kind: .event,
            session: "test-session",
            from: from
        ),
        payload: payload
    )
}
