import type {
  ReconnectOptions,
  MediaStreamLike,
  RTCPeerConnectionFactory,
} from "@driangle/starfish-client";

export interface P5Instance {
  remove?: () => void;
}

/**
 * Enables the realtime media plane (WebRTC mesh, RFC 0001). Pass `media: true`
 * to use browser defaults, or an object to customise. Media requires a WebRTC
 * transport, so setting this also turns on RTC in the underlying client.
 */
export interface MediaOptions {
  /**
   * Factory for `RTCPeerConnection`. Defaults to the browser global. Provide
   * one to run outside a browser (e.g. tests) or to inject ICE config.
   */
  factory?: RTCPeerConnectionFactory;
  /** ICE servers (STUN/TURN) forwarded to every peer connection. */
  iceServers?: unknown[];
  /**
   * Automatically open an RTC link to each peer that joins so shared media has
   * a path. Only the peer with the smaller id dials, to avoid offer glare.
   * Defaults to `true`.
   */
  autoConnect?: boolean;
}

/**
 * A remote peer's media stream, wrapped so a sketch can draw it directly:
 * `image(video.element, x, y, w, h)`.
 */
export interface RemoteVideo {
  /** Peer that is sharing this stream. */
  peerId: string;
  /** Media topic the stream was shared on, or `null` for session/subset scope. */
  topic: string | null;
  /** The underlying `MediaStream`. */
  stream: MediaStreamLike;
  /** Draw-ready object for p5's `image()` — a `p5.MediaElement` when p5 is available. */
  element: unknown;
  /** The backing `<video>` element (raw DOM node). */
  video: unknown;
}

export interface PresenceOptions {
  throttleMs?: number;
}

export interface StarfishP5Options {
  url: string;
  session: string;
  p5?: P5Instance;
  name?: string;
  meta?: Record<string, unknown>;
  presence?: PresenceOptions;
  auth?: { type: string; token?: string };
  reconnect?: ReconnectOptions;
  /** Enable WebRTC media sharing (camera/canvas). `true` uses browser defaults. */
  media?: MediaOptions | boolean;
}

export interface PeerPresence {
  id: string;
  name?: string;
  presence: Record<string, unknown>;
}

export interface PoolOptions {
  groupSize?: number;
  mode?: "auto" | "claim" | "mutual" | "propose" | "delegated";
  attributes?: Record<string, unknown>;
  filter?: Record<string, string>;
}

export type PoolMatchCallback = (match: { pool: string; peers: string[]; session: string }) => void;
