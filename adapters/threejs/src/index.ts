export { starfishThree } from "./factory.js";
export { StarfishThree } from "./starfish-three.js";
export { StarfishMedia } from "./media.js";
export type {
  ThreeLike,
  VideoTextureLike,
  RemoteTextureFactory,
  RemoteTextureHandle,
} from "./media-texture.js";
export type {
  StarfishThreeOptions,
  Peer,
  PeerCallbacks,
  PresenceOptions,
  PoolOptions,
  PolicyPoolOptions,
  PoolMatchCallback,
  MediaOptions,
  IceServer,
  RemoteTexture,
} from "./types.js";
// SDK types that appear in this adapter's own public signatures, re-exported so
// consumers can name them without importing `@driangle/starfish-client` directly.
export type { ShareOptions, Publication, MediaStreamLike } from "@driangle/starfish-client";

// Re-export the SDK's error type + codes so app authors can catch and branch on
// server errors (e.g. `project.lockdown`, `pool.policy_required`) without
// importing the client package directly.
export { StarfishError } from "@driangle/starfish-client";
export type { ServerErrorCode } from "@driangle/starfish-client";
