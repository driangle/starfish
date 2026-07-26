import Foundation

// Realtime media-plane value types (spec §18, RFC 0001). The Swift media API is
// track-centric: clients `share` a single `MediaTrack` scoped to the whole
// session, a subset of peers, or a topic, and receive remote tracks as a
// `RemoteStream(peerId, topic, track)`. It mirrors the Go/Python media surface
// adapted to the Swift seams.

/// An inbound remote media track, tagged with its origin peer and the media
/// topic it was shared on (spec §18.4). `topic` is nil for session- or
/// audience-scoped media.
public struct RemoteStream: Sendable {
    public let peerId: String
    public let topic: String?
    public let track: RemoteMediaTrack

    public init(peerId: String, topic: String?, track: RemoteMediaTrack) {
        self.peerId = peerId
        self.topic = topic
        self.track = track
    }
}

/// Selects the declarative scope of a shared track. Leaving both `to` and `topic`
/// unset shares to the whole session. `simulcast` is reserved for a future SFU
/// topology and is a no-op in the mesh phase (RFC 0001 §9).
public struct ShareOptions: Sendable {
    /// Scopes the share to a specific subset of peers.
    public var to: [String]?
    /// Scopes the share to whoever is subscribed to that media topic.
    public var topic: String?
    /// Reserved for a future SFU; ignored in the mesh phase.
    public var simulcast: [AnyCodable]?

    public init(to: [String]? = nil, topic: String? = nil, simulcast: [AnyCodable]? = nil) {
        self.to = to
        self.topic = topic
        self.simulcast = simulcast
    }
}

/// The declarative audience category for a publication (spec §18.1).
enum ScopeKind: Sendable, Equatable {
    case session
    case audience
    case topic
}

/// The internal, normalized form of `ShareOptions`. Keeping scope declarative
/// (rather than an imperative peer list) is the seam that lets a future SFU
/// strategy reuse the same publisher without app changes (RFC 0001 §9).
struct ResolvedScope: Sendable {
    let kind: ScopeKind
    let to: [String]
    let topic: String

    init(kind: ScopeKind, to: [String] = [], topic: String = "") {
        self.kind = kind
        self.to = to
        self.topic = topic
    }
}

/// Translates public `ShareOptions` into an internal `ResolvedScope`. Topic takes
/// precedence over an audience `to` list.
func resolveScope(_ options: ShareOptions?) -> ResolvedScope {
    if let topic = options?.topic, !topic.isEmpty {
        return ResolvedScope(kind: .topic, topic: topic)
    }
    if let to = options?.to, !to.isEmpty {
        return ResolvedScope(kind: .audience, to: to)
    }
    return ResolvedScope(kind: .session)
}
