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
  PoolMatchCallback,
  MediaOptions,
  IceServer,
  RemoteTexture,
} from "./types.js";
// SDK types that appear in this adapter's own public signatures, re-exported so
// consumers can name them without importing `@driangle/starfish-client` directly.
export type { ShareOptions, Publication, MediaStreamLike } from "@driangle/starfish-client";
