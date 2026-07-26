import Foundation

/// A handle to a local track the client is sharing (spec §18.1). A thin front for
/// the per-track state owned by `MediaPublisher`, exposing enable/replace/stop
/// without leaking the engine.
public final class Publication: @unchecked Sendable {
    private let publisher: MediaPublisher
    private let state: PublicationState

    init(publisher: MediaPublisher, state: PublicationState) {
        self.publisher = publisher
        self.state = state
    }

    /// The publication's identifier.
    public var id: String { state.id }

    /// Mutes (`false`) or unmutes (`true`) the publication. Muting replaces the
    /// outgoing track with nil on every peer so no media flows, without
    /// renegotiation; unmuting restores the track.
    public func setEnabled(_ enabled: Bool) {
        publisher.setEnabled(state, enabled)
    }

    /// Swaps the outgoing track on every peer without re-sharing or renegotiating
    /// (e.g. camera → screenshare).
    public func replaceTrack(_ track: MediaTrack) throws {
        try publisher.replaceTrack(state, track)
    }

    /// Stops sharing: detaches the track from all peers (renegotiating) and drops
    /// the publication. If the track conforms to `MediaTrackStoppable`, it is
    /// stopped too.
    public func stop() {
        publisher.unshare(state)
    }
}
