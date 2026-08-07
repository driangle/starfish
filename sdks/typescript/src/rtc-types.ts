/**
 * WebRTC transport types. Browser-neutral `Like` seams let the SDK be tested
 * without a real RTCPeerConnection while matching the browser API shape.
 */
import type {
  MediaStreamLike,
  MediaStreamTrackLike,
  RTCRtpSenderLike,
  RTCTrackEventLike,
  NegotiationState,
} from "./media-types.js";

export interface RTCDataChannelLike {
  readonly label: string;
  readonly readyState: string;
  send(data: string): void;
  close(): void;
  onopen: ((ev: any) => void) | null;
  onclose: ((ev: any) => void) | null;
  onmessage: ((ev: any) => void) | null;
  onerror: ((ev: any) => void) | null;
}

export interface RTCSessionDescriptionLike {
  type: string;
  sdp: string;
}

export interface RTCIceCandidateLike {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
}

export interface RTCPeerConnectionLike {
  readonly connectionState: string;
  readonly signalingState: string;
  createOffer(): Promise<RTCSessionDescriptionLike>;
  createAnswer(): Promise<RTCSessionDescriptionLike>;
  setLocalDescription(desc: RTCSessionDescriptionLike): Promise<void>;
  setRemoteDescription(desc: RTCSessionDescriptionLike): Promise<void>;
  addIceCandidate(candidate: RTCIceCandidateLike): Promise<void>;
  createDataChannel(label: string, opts?: any): RTCDataChannelLike;
  addTrack(track: MediaStreamTrackLike, ...streams: MediaStreamLike[]): RTCRtpSenderLike;
  removeTrack(sender: RTCRtpSenderLike): void;
  getSenders(): RTCRtpSenderLike[];
  close(): void;
  onicecandidate: ((ev: { candidate: RTCIceCandidateLike | null }) => void) | null;
  ondatachannel: ((ev: { channel: RTCDataChannelLike }) => void) | null;
  onconnectionstatechange: ((ev: any) => void) | null;
  ontrack: ((ev: RTCTrackEventLike) => void) | null;
  onnegotiationneeded: ((ev: any) => void) | null;
}

/**
 * An ICE (STUN/TURN) server, matching the browser `RTCIceServer` shape.
 * Forwarded verbatim to every peer connection the factory creates.
 */
export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export type RTCPeerConnectionFactory = (config?: {
  iceServers?: IceServer[];
}) => RTCPeerConnectionLike;

export interface RTCOptions {
  /**
   * Creates the underlying peer connection. Optional: defaults to the runtime's
   * global `RTCPeerConnection` (browsers), mirroring `webSocketFactory`. Provide
   * one to run outside a browser (e.g. `@roamhq/wrtc` in Node).
   */
  peerConnectionFactory?: RTCPeerConnectionFactory;
  /** ICE servers forwarded to every peer connection. The single source of truth. */
  iceServers?: IceServer[];
}

/**
 * Lifecycle of a single peer-to-peer RTC connection. Deliberately distinct from
 * the client's {@link ConnectionState} (which has no `failed` state and adds
 * `reconnecting`): a peer link and the server connection have different
 * lifecycles, so they are modeled as separate unions rather than forced to share one.
 */
export type RTCPeerState = "connecting" | "connected" | "disconnected" | "failed";

export interface RTCPeerInfo {
  peerId: string;
  state: RTCPeerState;
  channels: string[];
}

export interface PeerEntry {
  pc: RTCPeerConnectionLike;
  channels: Map<string, RTCDataChannelLike>;
  requestedChannels: string[];
  state: RTCPeerState;
  isInitiator: boolean;
  neg: NegotiationState;
}
