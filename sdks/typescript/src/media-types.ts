/**
 * Realtime media-plane types (spec §18). Browser-neutral `Like` seams keep the
 * SDK testable without a real WebRTC stack; public types (`RemoteStream`,
 * `ShareOptions`, `Publication`) describe the friendly media API.
 */

export interface MediaStreamTrackLike {
  readonly id: string;
  readonly kind: string;
  enabled: boolean;
  stop(): void;
  onended: ((ev: any) => void) | null;
}

export interface MediaStreamLike {
  readonly id: string;
  getTracks(): MediaStreamTrackLike[];
}

export interface RTCRtpSenderLike {
  readonly track: MediaStreamTrackLike | null;
  replaceTrack(track: MediaStreamTrackLike | null): Promise<void>;
}

export interface RTCTrackEventLike {
  track: MediaStreamTrackLike;
  streams: MediaStreamLike[];
}

/** Internal event emitted by the RTC layer when a remote track arrives. */
export interface RemoteTrackEvent {
  peerId: string;
  streams: MediaStreamLike[];
  track: MediaStreamTrackLike;
}

/**
 * Perfect-negotiation state for a single peer connection (spec §18.3).
 * `polite` peers roll back on an offer collision; `impolite` peers ignore it.
 */
export interface NegotiationState {
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
}

/** An inbound remote media stream, tagged with its origin peer and topic (§18.4). */
export interface RemoteStream {
  peerId: string;
  /**
   * Media topic the stream was shared on, or `null` for session/audience scope.
   * Inbound streams use `null` (a present, known "no topic" value); the outbound
   * {@link ShareOptions.topic} is optional (`undefined` = omitted). The
   * present-null vs absent-undefined distinction is deliberate.
   */
  topic: string | null;
  stream: MediaStreamLike;
}

/**
 * Options for `media.share`. Omitting both `to` and `topic` shares to the whole
 * session. `simulcast` is reserved for the future SFU topology and is a no-op in mesh.
 */
export interface ShareOptions {
  /** Share to a specific subset of peers (audience scope). */
  to?: string[];
  /** Share to whoever is subscribed to this media topic (topic scope). */
  topic?: string;
  /** Reserved for SFU layer selection; ignored in the mesh phase. */
  simulcast?: unknown;
}

/** A handle to a local stream the client is sharing. */
export interface Publication {
  readonly id: string;
  /** Mute/unmute by toggling `enabled` on every track in the publication. */
  setEnabled(enabled: boolean): void;
  /** Swap the outgoing track without re-sharing or renegotiating. */
  replaceTrack(track: MediaStreamTrackLike): Promise<void>;
  /** Stop sharing: remove tracks from all peers (renegotiates) and stop them. */
  stop(): void;
}
