import type {
  ReconnectOptions,
  MediaStreamLike,
  RTCPeerConnectionFactory,
  IceServer,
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
  iceServers?: IceServer[];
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
  /**
   * The Project this sketch connects to (§3.5) — the isolation scope that owns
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
   * Declared matchmaking policy to be matched through on `start()` — the sketch
   * joins the Project and the server routes it into a session, with no
   * client-side matchmaking. Requires a `project`; ignored when `session` is set.
   * Omit to use the Project's `default` policy.
   */
  policy?: string;
  /** Matchmaking attributes sent when joining via a `policy` (§7.4 filtering). */
  attributes?: Record<string, unknown>;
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

/**
 * Options for the legacy ad-hoc pool entry (`joinPool`): the client names the
 * pool and supplies its config. Works only in implicit / non-lockdown Projects
 * (§7.3); a locked-down Project rejects ad-hoc config with `project.lockdown`.
 * Prefer `joinPolicy` (or a policy-based `start()`) for declared Projects.
 */
export interface PoolOptions {
  groupSize?: number;
  mode?: "auto" | "claim" | "mutual" | "propose" | "delegated";
  attributes?: Record<string, unknown>;
  filter?: Record<string, string>;
}

/**
 * Options for policy-based pool entry (`joinPolicy`): the client references a
 * declared matchmaking policy by name. The policy owns `mode`/`groupSize`/
 * `filter` server-side, so the client only supplies matchmaking `attributes`.
 */
export interface PolicyPoolOptions {
  attributes?: Record<string, unknown>;
}

export type PoolMatchCallback = (match: { pool: string; peers: string[]; session: string }) => void;
