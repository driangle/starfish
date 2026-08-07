package starfish

// publicationState is the mutable bookkeeping for one shared track.
type publicationState struct {
	id      string
	track   TrackLocal
	scope   resolvedScope
	enabled bool

	// senders maps peerID → the RTP sender returned by AddTrack, so the track
	// can be replaced/removed per peer.
	senders map[string]rtpSender
	// senderTrackIDs maps peerID → the track id advertised in media.map for that
	// peer. Captured at AddTrack time and kept stable across ReplaceTrack.
	senderTrackIDs map[string]string
}

// Publication is a handle to a local track the client is sharing (spec §18.1).
//
// Its three mutators — SetEnabled, ReplaceTrack, and Stop — share one error
// contract: each applies to every peer the track is attached to and returns a
// joined error (errors.Join) of any per-peer failures. A non-nil error means the
// change did not take effect on at least one peer; the publication's own state is
// still updated, so the failed peers self-heal on the next reconcile. A nil error
// means the change applied everywhere.
type Publication struct {
	pub *mediaPublisher
	st  *publicationState
}

// ID returns the publication's identifier.
func (p *Publication) ID() string { return p.st.id }

// SetEnabled mutes (false) or unmutes (true) the publication. Muting replaces the
// outgoing track with nil on every peer so no media flows, without renegotiation;
// unmuting restores the track. This is pion's negotiation-free mute. See the
// Publication doc for the shared error contract.
func (p *Publication) SetEnabled(enabled bool) error {
	return p.pub.setEnabled(p.st, enabled)
}

// ReplaceTrack swaps the outgoing track on every peer without re-sharing or
// renegotiating (e.g. camera → screenshare). See the Publication doc for the
// shared error contract.
func (p *Publication) ReplaceTrack(track TrackLocal) error {
	return p.pub.replaceTrack(p.st, track)
}

// Stop stops sharing: detaches the track from all peers (renegotiating) and drops
// the publication. If the track implements Stop(), it is stopped too. See the
// Publication doc for the shared error contract.
func (p *Publication) Stop() error {
	return p.pub.unshare(p.st)
}
