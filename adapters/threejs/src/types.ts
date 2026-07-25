import type {
  ReconnectOptions,
  MediaStreamLike,
  RTCPeerConnectionFactory,
} from "@driangle/starfish-client";
import type { ThreeLike } from "./media-texture.js";

export interface Peer {
  id: string;
  name?: string;
  presence: Record<string, unknown>;
}

/**
 * Enables the realtime media plane (WebRTC mesh, RFC 0001). Pass `media: true`
 * to use browser defaults, or an object to customise. Media requires a WebRTC
 * transport, so setting this also turns on RTC in the underlying client.
 */
export interface MediaOptions {
  /**
   * The `THREE` namespace (or anything exposing `VideoTexture`). Provide it so
   * the adapter can build video textures without importing `three` itself.
   * Falls back to the `globalThis.THREE` global when omitted.
   */
  three?: ThreeLike;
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
 * A remote peer's media stream, wrapped as a `THREE.VideoTexture` so it can be
 * dropped onto a material: `material.map = remote.texture`.
 */
export interface RemoteTexture {
  /** Peer that is sharing this stream. */
  peerId: string;
  /** Media topic the stream was shared on, or `null` for session/subset scope. */
  topic: string | null;
  /** The underlying `MediaStream`. */
  stream: MediaStreamLike;
  /** The `THREE.VideoTexture` — assign to `material.map`. */
  texture: unknown;
  /** The backing `<video>` element (raw DOM node). */
  video: unknown;
}

export interface PeerCallbacks {
  onJoin?: (peer: Peer) => void;
  onUpdate?: (peer: Peer) => void;
  onLeave?: (peer: Peer) => void;
}

export interface PresenceOptions {
  throttleMs?: number;
}

export interface PoolOptions {
  groupSize?: number;
  mode?: "auto" | "claim" | "mutual" | "propose" | "delegated";
  attributes?: Record<string, unknown>;
  filter?: Record<string, string>;
}

export type PoolMatchCallback = (match: { pool: string; peers: string[]; session: string }) => void;

export interface StarfishThreeOptions {
  url: string;
  session: string;
  name?: string;
  meta?: Record<string, unknown>;
  presence?: PresenceOptions;
  peers?: PeerCallbacks;
  auth?: { type: string; token?: string };
  reconnect?: ReconnectOptions;
  /** Enable WebRTC media sharing (camera/canvas). `true` uses browser defaults. */
  media?: MediaOptions | boolean;
}
