export { StarfishClient } from "./client.js";
export { StarfishError } from "./types.js";

export type { ServerErrorCode } from "./types.js";

export type {
  StarfishFrame,
  StarfishHeader,
  DeliveryOptions,
  HeaderOptions,
  PublishOptions,
  StarfishClientOptions,
  ReconnectOptions,
  ClientIdentity,
  JoinOptions,
  SnapshotStateMode,
  JoinSnapshot,
  JoinSnapshotEntry,
  ClientInfo,
  SetOptions,
  StateOp,
  StateResult,
  StateSubscribeOptions,
  EventFilter,
  ConnectionState,
  WebSocketLike,
  WebSocketFactory,
  RTCOptions,
  RTCPeerConnectionLike,
  RTCPeerConnectionFactory,
  RTCDataChannelLike,
  RTCSessionDescriptionLike,
  RTCIceCandidateLike,
  RTCPeerState,
  RTCPeerInfo,
  MediaStreamLike,
  MediaStreamTrackLike,
  RTCRtpSenderLike,
  RTCTrackEventLike,
  ShareOptions,
  RemoteStream,
  Publication,
} from "./types.js";

export type {
  PoolMode,
  PoolRole,
  PoolMember,
  PoolEnterOptions,
  PoolPolicyEnterOptions,
  PoolMatchedEvent,
} from "./pool-types.js";

export { Observable, EventStream, type ReadonlyObservable, type Unsubscribe } from "./emitter.js";
export { Clock } from "./clock.js";
export { Presence } from "./presence.js";
export { Pool } from "./pool.js";
export { Media } from "./media.js";
