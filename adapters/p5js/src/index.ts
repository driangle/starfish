export { starfishP5 } from "./factory.js";
export { StarfishP5 } from "./starfish-p5.js";
export { StarfishMedia } from "./media.js";
export type { RemoteVideoFactory, RemoteVideoHandle } from "./media-video.js";
export type {
  StarfishP5Options,
  PeerPresence,
  PresenceOptions,
  P5Instance,
  PoolOptions,
  PolicyPoolOptions,
  PoolMatchCallback,
  MediaOptions,
  RemoteVideo,
} from "./types.js";

// Re-export the SDK's error type + codes so sketch authors can catch and branch
// on server errors (e.g. `project.lockdown`, `pool.policy_required`) without
// importing the client package directly.
export { StarfishError } from "@driangle/starfish-client";
export type { ServerErrorCode } from "@driangle/starfish-client";

// Re-export the SDK types that surface in this adapter's own public signatures,
// so the API is self-contained: a consumer can name every option and return
// value without a direct `@driangle/starfish-client` import.
export type {
  // `StarfishMedia.share`/`shareCamera`/`shareCanvas` (input + return).
  MediaStreamLike,
  ShareOptions,
  Publication,
  // `MediaOptions` / `StarfishP5Options` fields.
  IceServer,
  RTCPeerConnectionFactory,
  ReconnectOptions,
} from "@driangle/starfish-client";
