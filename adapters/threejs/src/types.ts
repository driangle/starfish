import type {
  ReconnectOptions,
  MediaStreamLike,
  RTCPeerConnectionFactory,
  PoolMode,
} from "@driangle/starfish-client";
import type { ThreeLike, VideoTextureLike } from "./media-texture.js";

/**
 * A STUN/TURN server for the WebRTC transport, matching the browser's
 * `RTCIceServer` shape. Forwarded verbatim to every peer connection.
 */
export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

/** A remote client in the session and its latest presence. */
export interface Peer {
  /** The peer's client id. */
  id: string;
  /** The peer's display name, if it set one. */
  name?: string;
  /** The peer's latest presence payload. */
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
  iceServers?: IceServer[];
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
  /** The `THREE.VideoTexture` — the usual handle; assign it to `material.map`. */
  texture: VideoTextureLike;
  /** The backing `<video>` element — reach for it only for raw playback/DOM control. */
  video: HTMLVideoElement;
}

/** Peer lifecycle callbacks, passed as `peers` in {@link StarfishThreeOptions}. */
export interface PeerCallbacks {
  /** A new peer joined the session. */
  onJoin?: (peer: Peer) => void;
  /** An existing peer updated its presence. */
  onUpdate?: (peer: Peer) => void;
  /** A peer left the session. */
  onLeave?: (peer: Peer) => void;
}

/** Presence throttling options. */
export interface PresenceOptions {
  /** Minimum ms between presence sends (leading + trailing edge). Defaults to 50. */
  throttleMs?: number;
}

/**
 * Options for the legacy ad-hoc pool entry ({@link StarfishThree.joinPool}): the
 * client names the pool and supplies its config. Works only in implicit /
 * non-lockdown Projects (§7.3); a locked-down Project rejects ad-hoc config with
 * `project.lockdown`. Prefer {@link StarfishThree.joinPolicy} (or a policy-based
 * `start()`) for declared Projects.
 */
export interface PoolOptions {
  /** Number of peers a match groups together. Defaults to 2. */
  groupSize?: number;
  /** Matchmaking strategy (`auto`, `claim`, `mutual`, `propose`, `delegated`). Defaults to `auto`. */
  mode?: PoolMode;
  /** This peer's own traits, advertised to the pool for others to match on. */
  attributes?: Record<string, unknown>;
  /**
   * Constrains who this peer will match with: only peers whose advertised
   * `attributes` contain these exact key/value pairs are eligible. Where
   * `attributes` describes *you*, `filter` describes the peers *you* want.
   */
  filter?: Record<string, string>;
}

/**
 * Options for policy-based pool entry ({@link StarfishThree.joinPolicy}): the
 * client references a declared matchmaking policy by name. The policy owns
 * `mode`/`groupSize`/`filter` server-side, so the client only supplies
 * matchmaking `attributes`.
 */
export interface PolicyPoolOptions {
  /** This peer's own traits, advertised for the policy to match on (§7.4 filtering). */
  attributes?: Record<string, unknown>;
}

/** Fired when a pool match forms: the matched peers and the session to join. */
export type PoolMatchCallback = (match: { pool: string; peers: string[]; session: string }) => void;

/** Options for creating a {@link StarfishThree} adapter. */
export interface StarfishThreeOptions {
  /** Starfish server URL, e.g. `ws://localhost:8080/starfish`. */
  url: string;
  /**
   * The Project this app connects to (§3.5) — the isolation scope that owns
   * matchmaking policies. Omit for the reserved `"default"` Project (implicit,
   * permissive, zero-config local dev). A Project provisioned through the
   * control-plane API is *declared* and may be locked down.
   */
  project?: string;
  /**
   * Join this named session directly on `start()`. Works in implicit and
   * non-lockdown Projects. Omit `session` and set a `project` to be matched into
   * a session by a policy instead (see `policy`).
   */
  session?: string;
  /**
   * Declared matchmaking policy to be matched through on `start()` — the app
   * joins the Project and the server routes it into a session, with no
   * client-side matchmaking. Requires a `project`; ignored when `session` is set.
   * Omit to use the Project's `default` policy.
   */
  policy?: string;
  /** Matchmaking attributes sent when joining via a `policy` (§7.4 filtering). */
  attributes?: Record<string, unknown>;
  /** This client's display name, surfaced to peers via presence. */
  name?: string;
  /** Arbitrary metadata attached to this client. */
  meta?: Record<string, unknown>;
  /** Presence throttling. */
  presence?: PresenceOptions;
  /** Peer lifecycle callbacks. */
  peers?: PeerCallbacks;
  /** Authentication credentials for the server. */
  auth?: { type: string; token?: string };
  /** Reconnect behaviour for the underlying client. */
  reconnect?: ReconnectOptions;
  /** Enable WebRTC media sharing (camera/canvas). `true` uses browser defaults. */
  media?: MediaOptions | boolean;
}
