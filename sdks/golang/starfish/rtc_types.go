package starfish

import "sync"

// RTCPeerState is the lifecycle state of an RTC peer connection.
type RTCPeerState string

const (
	// RTCConnecting means the peer connection is being negotiated.
	RTCConnecting RTCPeerState = "connecting"
	// RTCConnected means the peer connection is established.
	RTCConnected RTCPeerState = "connected"
	// RTCDisconnected means the peer connection was torn down.
	RTCDisconnected RTCPeerState = "disconnected"
	// RTCFailed means ICE negotiation failed.
	RTCFailed RTCPeerState = "failed"
)

// defaultChannels are the standard data channels established when none are specified.
var defaultChannels = []string{"control", "stream", "state"}

// RTCPeerInfo is a snapshot of a peer connection's state.
type RTCPeerInfo struct {
	PeerID   string
	State    RTCPeerState
	Channels []string
}

// ICEServer describes a STUN/TURN server for ICE negotiation.
type ICEServer struct {
	URLs       []string `json:"urls"`
	Username   string   `json:"username,omitempty"`
	Credential string   `json:"credential,omitempty"`
}

// RTCOptions configures the RTC data plane. Providing it on ClientOptions
// enables WebRTC and advertises the rtc capability during the handshake.
type RTCOptions struct {
	// ICEServers is an optional fallback list used when the server does not
	// supply ICE configuration in its welcome.
	ICEServers []ICEServer

	// factory builds peer connections. It defaults to the pion implementation
	// and is overridden in tests to inject a fake.
	factory peerConnectionFactory
}

// SessionDescription is a transport-neutral SDP offer/answer.
type SessionDescription struct {
	Type string
	SDP  string
}

// ICECandidateInit mirrors the browser RTCIceCandidateInit dictionary and is
// the wire shape carried in rtc/ice signaling payloads.
type ICECandidateInit struct {
	Candidate     string  `json:"candidate"`
	SDPMid        *string `json:"sdpMid,omitempty"`
	SDPMLineIndex *uint16 `json:"sdpMLineIndex,omitempty"`
}

// dataChannelInit configures a data channel. A nil field means "use the
// WebRTC default" (ordered, reliable).
type dataChannelInit struct {
	Ordered        *bool
	MaxRetransmits *uint16
}

// dataChannelLike is the pion-free contract for a single data channel, so the
// signaling and orchestration layers can be tested without a real WebRTC stack.
type dataChannelLike interface {
	Label() string
	ReadyState() string
	Send(data []byte) error
	Close() error
	OnOpen(func())
	OnClose(func())
	OnMessage(func([]byte))
}

// peerConnectionLike is the pion-free contract for a peer connection.
type peerConnectionLike interface {
	CreateOffer() (SessionDescription, error)
	CreateAnswer() (SessionDescription, error)
	SetLocalDescription(SessionDescription) error
	SetRemoteDescription(SessionDescription) error
	AddICECandidate(ICECandidateInit) error
	CreateDataChannel(label string, init dataChannelInit) (dataChannelLike, error)
	SignalingState() string
	ConnectionState() string
	LocalDescription() *SessionDescription
	Close() error
	OnICECandidate(func(*ICECandidateInit))
	OnDataChannel(func(dataChannelLike))
	OnConnectionStateChange(func(state string))
}

// peerConnectionFactory builds a peer connection with the given ICE servers.
type peerConnectionFactory func(iceServers []ICEServer) (peerConnectionLike, error)

// negotiationState tracks perfect-negotiation bookkeeping for a peer.
type negotiationState struct {
	polite                       bool
	makingOffer                  bool
	ignoreOffer                  bool
	isSettingRemoteAnswerPending bool
}

// newNegotiationState seeds negotiation state; the connection initiator is the
// impolite peer and the answerer is polite.
func newNegotiationState(isInitiator bool) negotiationState {
	return negotiationState{polite: !isInitiator}
}

// peerEntry is the mutable bookkeeping for a single peer connection. Its mutex
// serializes signaling steps (offer/answer/ice) for that peer.
type peerEntry struct {
	mu                sync.Mutex
	pc                peerConnectionLike
	channels          map[string]dataChannelLike
	requestedChannels []string
	state             RTCPeerState
	isInitiator       bool
	neg               negotiationState

	// remoteSet reports whether a remote description has been applied. ICE
	// candidates that arrive earlier are buffered in pendingCandidates and
	// flushed once the remote description is set.
	remoteSet         bool
	pendingCandidates []ICECandidateInit
}
