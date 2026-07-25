package starfish

// Realtime media-plane types (spec §18, RFC 0001). The Go media API is
// track-centric: clients Share a single pion TrackLocal scoped to the whole
// session, a subset of peers, or a topic, and receive remote tracks as a
// RemoteStream{PeerID, Topic, Track}. It mirrors the TypeScript/Python media
// surface adapted to pion.

// RemoteStream is an inbound remote media track, tagged with its origin peer and
// the media topic it was shared on (spec §18.4). Topic is empty for session- or
// audience-scoped media.
type RemoteStream struct {
	PeerID string
	Topic  string
	Track  RemoteTrack
}

// ShareOptions selects the declarative scope of a shared track. Leaving both To
// and Topic unset shares to the whole session. Simulcast is reserved for the
// future SFU topology and is a no-op in the mesh phase (RFC 0001 §9).
type ShareOptions struct {
	// To scopes the share to a specific subset of peers.
	To []string
	// Topic scopes the share to whoever is subscribed to that media topic.
	Topic string
	// Simulcast is reserved for a future SFU; ignored in the mesh phase.
	Simulcast any
}

// scopeKind is the declarative audience category for a publication (spec §18.1).
type scopeKind string

const (
	scopeSession  scopeKind = "session"
	scopeAudience scopeKind = "audience"
	scopeTopic    scopeKind = "topic"
)

// resolvedScope is the internal, normalized form of ShareOptions. Keeping scope
// declarative (rather than an imperative peer list) is the seam that lets a
// future SFU strategy reuse the same publisher without app changes (RFC 0001 §9).
type resolvedScope struct {
	kind  scopeKind
	to    []string
	topic string
}

// resolveScope translates public ShareOptions into an internal resolvedScope.
func resolveScope(opts *ShareOptions) resolvedScope {
	if opts != nil && opts.Topic != "" {
		return resolvedScope{kind: scopeTopic, topic: opts.Topic}
	}
	if opts != nil && len(opts.To) > 0 {
		to := make([]string, len(opts.To))
		copy(to, opts.To)
		return resolvedScope{kind: scopeAudience, to: to}
	}
	return resolvedScope{kind: scopeSession}
}

// remoteTrackEvent is the internal signal emitted when a remote track arrives.
type remoteTrackEvent struct {
	peerID string
	track  RemoteTrack
}
