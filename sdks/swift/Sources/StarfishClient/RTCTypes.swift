import Foundation

// This file defines the RTC data-plane value types and the pion-free protocol
// seams the signaling/orchestration layers talk to. Keeping the seams free of
// any concrete WebRTC dependency lets glare handling and routing be unit-tested
// with a fake, and lets the real backend (stasel/WebRTC) be injected via a
// factory. Mirrors the Go SDK's rtc_types.go.

// MARK: - Value types

/// Lifecycle state of an RTC peer connection.
public enum RTCPeerState: String, Sendable, Codable {
    /// The peer connection is being negotiated.
    case connecting
    /// The peer connection is established.
    case connected
    /// The peer connection was torn down.
    case disconnected
    /// ICE negotiation failed.
    case failed
}

/// A snapshot of a peer connection's state.
public struct RTCPeerInfo: Sendable, Equatable {
    public let peerId: String
    public let state: RTCPeerState
    public let channels: [String]

    public init(peerId: String, state: RTCPeerState, channels: [String]) {
        self.peerId = peerId
        self.state = state
        self.channels = channels
    }
}

/// A STUN/TURN server used for ICE negotiation.
public struct ICEServer: Sendable, Codable, Equatable {
    public var urls: [String]
    public var username: String?
    public var credential: String?

    public init(urls: [String], username: String? = nil, credential: String? = nil) {
        self.urls = urls
        self.username = username
        self.credential = credential
    }
}

/// A transport-neutral SDP offer/answer.
public struct SessionDescription: Sendable, Equatable {
    public var type: String
    public var sdp: String

    public init(type: String, sdp: String) {
        self.type = type
        self.sdp = sdp
    }
}

/// Mirrors the browser `RTCIceCandidateInit` dictionary and is the wire shape
/// carried in `rtc/ice` signaling payloads.
public struct ICECandidateInit: Sendable, Equatable {
    public var candidate: String
    public var sdpMid: String?
    public var sdpMLineIndex: UInt16?

    public init(candidate: String, sdpMid: String? = nil, sdpMLineIndex: UInt16? = nil) {
        self.candidate = candidate
        self.sdpMid = sdpMid
        self.sdpMLineIndex = sdpMLineIndex
    }
}

/// Configures a data channel. A nil field means "use the WebRTC default"
/// (ordered, reliable).
public struct DataChannelInit: Sendable, Equatable {
    public var ordered: Bool?
    public var maxRetransmits: UInt16?

    public init(ordered: Bool? = nil, maxRetransmits: UInt16? = nil) {
        self.ordered = ordered
        self.maxRetransmits = maxRetransmits
    }
}

// MARK: - Options

/// Builds a peer connection with the given ICE servers. Injected via
/// `RTCOptions.factory`; the concrete `stasel/WebRTC` adapter is provided by a
/// separate opt-in product (with the media task).
public typealias PeerConnectionFactory = @Sendable (_ iceServers: [ICEServer]) throws -> PeerConnectionLike

/// Configures the RTC data plane. Providing it on `StarfishClientOptions`
/// enables WebRTC and advertises the `rtc` capability during the handshake.
public struct RTCOptions: Sendable {
    /// Optional fallback ICE servers, used when the server does not supply ICE
    /// configuration in its welcome.
    public var iceServers: [ICEServer]

    /// Builds peer connections. Nil until a backend adapter is injected; when
    /// nil, establishing an RTC connection throws a descriptive error.
    public var factory: PeerConnectionFactory?

    public init(iceServers: [ICEServer] = [], factory: PeerConnectionFactory? = nil) {
        self.iceServers = iceServers
        self.factory = factory
    }
}

// MARK: - Seam protocols

/// The pion-free contract for a single data channel, so signaling and
/// orchestration can be tested without a real WebRTC stack.
public protocol DataChannelLike: AnyObject, Sendable {
    var label: String { get }
    var readyState: String { get }
    func send(_ data: Data) throws
    func close()
    func onOpen(_ handler: @escaping () -> Void)
    func onClose(_ handler: @escaping () -> Void)
    func onMessage(_ handler: @escaping (Data) -> Void)
}

/// The pion-free contract for a peer connection. Includes the media-plane hooks
/// (track add/remove, `onTrack`, `onSignalingStateChange`) the media plane drives
/// (spec §18, RFC 0001), so glare and renegotiation can be unit-tested with a fake.
public protocol PeerConnectionLike: AnyObject, Sendable {
    func createOffer() throws -> SessionDescription
    func createAnswer() throws -> SessionDescription
    func setLocalDescription(_ description: SessionDescription) throws
    func setRemoteDescription(_ description: SessionDescription) throws
    func addICECandidate(_ candidate: ICECandidateInit) throws
    func createDataChannel(label: String, options: DataChannelInit) throws -> DataChannelLike
    var signalingState: String { get }
    var connectionState: String { get }
    func localDescription() -> SessionDescription?
    func close()
    /// Fires per gathered ICE candidate; nil is the end-of-candidates sentinel.
    func onICECandidate(_ handler: @escaping (ICECandidateInit?) -> Void)
    func onDataChannel(_ handler: @escaping (DataChannelLike) -> Void)
    func onConnectionStateChange(_ handler: @escaping (String) -> Void)

    // Media plane (spec §18, RFC 0001). Track add/remove drives renegotiation;
    // `onSignalingStateChange` lets the manager flush a deferred renegotiation
    // once signaling returns to "stable".
    func addTrack(_ track: MediaTrack) throws -> RTPSender
    func removeTrack(_ sender: RTPSender)
    func onTrack(_ handler: @escaping (RemoteMediaTrack) -> Void)
    func onSignalingStateChange(_ handler: @escaping (String) -> Void)
}

// MARK: - Media seam protocols

/// The minimal contract for an outbound media track the client shares. A real
/// `stasel/WebRTC` `RTCMediaStreamTrack` (video or audio) satisfies it via the
/// backend adapter; the fake track satisfies it directly.
public protocol MediaTrack: AnyObject, Sendable {
    /// The track's identifier, carried in the SDP msid and used as the
    /// track↔topic correlation key in the `media.map` tag (spec §18.4).
    var id: String { get }
}

/// The minimal contract for an inbound media track surfaced to the app. The
/// backend adapter wraps the concrete `RTCMediaStreamTrack`; `RemoteStream`
/// exposes it as its `track`.
public protocol RemoteMediaTrack: AnyObject, Sendable {
    var id: String { get }
    /// The track kind, `"audio"` or `"video"`.
    var kind: String { get }
    /// The MediaStream id the track belongs to.
    var streamId: String { get }
}

/// The pion-free contract for an outgoing RTP sender, used to replace or detach
/// the track on an established connection without renegotiating.
public protocol RTPSender: AnyObject, Sendable {
    /// Swaps the sender's outgoing track. A nil track mutes the sender (no media
    /// flows) without renegotiation.
    func replaceTrack(_ track: MediaTrack?) throws
}

// MARK: - Channels

/// Standard data-channel labels (protocol spec §15).
public enum RTCChannel {
    public static let control = "starfish.control"
    public static let stream = "starfish.stream"
    public static let state = "starfish.state"
}

/// The standard data channels established when none are specified.
let defaultRTCChannels = ["control", "stream", "state"]

/// Pairs a data-channel key with its label and WebRTC init options. Control and
/// state are reliable/ordered; stream is unordered/unreliable (protocol spec §15).
let rtcChannelConfigs: [String: (label: String, options: DataChannelInit)] = [
    "control": (RTCChannel.control, DataChannelInit(ordered: true)),
    "stream": (RTCChannel.stream, DataChannelInit(ordered: false, maxRetransmits: 0)),
    "state": (RTCChannel.state, DataChannelInit(ordered: true)),
]

/// Bounds frame size per channel label (protocol spec §26).
let rtcChannelSizeLimits: [String: Int] = [
    RTCChannel.control: Limits.maxRTCControlSize,
    RTCChannel.stream: Limits.maxRTCStreamSize,
    RTCChannel.state: Limits.maxRTCControlSize,
]

// MARK: - Negotiation / peer bookkeeping

/// Perfect-negotiation bookkeeping for a peer. The connection initiator is the
/// impolite peer and the answerer is polite.
struct NegotiationState {
    var polite: Bool
    var makingOffer = false
    var ignoreOffer = false
    var isSettingRemoteAnswerPending = false

    init(isInitiator: Bool) {
        self.polite = !isInitiator
    }
}

/// Mutable bookkeeping for a single peer connection. Its lock serializes
/// signaling steps (offer/answer/ice) for that peer.
final class PeerEntry: @unchecked Sendable {
    let lock = NSLock()
    let pc: PeerConnectionLike
    var channels: [String: DataChannelLike] = [:]
    let requestedChannels: [String]
    var state: RTCPeerState = .connecting
    let isInitiator: Bool
    var neg: NegotiationState

    /// Whether a remote description has been applied. ICE candidates that arrive
    /// earlier are buffered in `pendingCandidates` and flushed once it is set.
    var remoteSet = false
    var pendingCandidates: [ICECandidateInit] = []

    /// Records that a media-plane renegotiation was requested while the connection
    /// was mid-negotiation. It is flushed when signaling returns to "stable"
    /// (spec §18.3).
    var renegPending = false

    init(pc: PeerConnectionLike, requestedChannels: [String], isInitiator: Bool) {
        self.pc = pc
        self.requestedChannels = requestedChannels
        self.isInitiator = isInitiator
        self.neg = NegotiationState(isInitiator: isInitiator)
    }
}
