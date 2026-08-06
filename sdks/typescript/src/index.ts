export { StarfishClient } from "./client.js";
export { StarfishError } from "./types.js";

export type { ServerErrorCode, ClientErrorCode, StarfishErrorCode } from "./types.js";

export type {
  StarfishFrame,
  StarfishHeader,
  DeliveryOptions,
  HeaderOptions,
  PublishOptions,
  SubscribeResult,
  StarfishClientOptions,
  AuthOptions,
  ReconnectOptions,
  ClientIdentity,
  JoinOptions,
  JoinResult,
  SnapshotStateMode,
  JoinSnapshot,
  JoinSnapshotEntry,
  ClientInfo,
  SetOptions,
  GetOptions,
  StateScope,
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
  IceServer,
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
  PoolProposalEvent,
  PoolClaimRejectedEvent,
  PoolEnterResult,
  PoolAssignResult,
  PoolAssignment,
} from "./pool-types.js";

export {
  Observable,
  EventStream,
  type ReadonlyObservable,
  type Subscribable,
  type Unsubscribe,
} from "./emitter.js";
export { Clock } from "./clock.js";
export { Presence } from "./presence.js";
export { Pool } from "./pool.js";
export { Media } from "./media.js";
export { Topics } from "./topics.js";
export { Messaging } from "./messaging.js";
export { State } from "./state.js";
