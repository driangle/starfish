import type {
  StarfishFrame,
  RTCPeerConnectionLike,
  RTCDataChannelLike,
  RemoteTrackEvent,
  PeerEntry,
} from "./types.js";
import type { Connection } from "./connection.js";
import type { Session } from "./session.js";
import { nextId } from "./id.js";
import { EventStream } from "./emitter.js";
import {
  createPeerConnection,
  setupDataChannel,
  newNegotiationState,
} from "./rtc-peer-connection.js";

const DEFAULT_CHANNELS = ["control", "stream", "state"];

export interface SignalingContext {
  connection: Connection;
  session: Session;
  rtcOptions: { factory: any; iceServers?: any[] };
  peers: Map<string, PeerEntry>;
  frames$: EventStream<StarfishFrame>;
  remoteTracks$: EventStream<RemoteTrackEvent>;
  updatePeers: () => void;
  requireSession: () => string;
}

/** Create a peer entry (as answerer/impolite-less side) and wire its data channels. */
function ensureAnswererEntry(ctx: SignalingContext, peerId: string, channels: string[]): PeerEntry {
  const existing = ctx.peers.get(peerId);
  if (existing) return existing;

  const pc = createPeerConnection({ peerId, ...ctx });
  const entry: PeerEntry = {
    pc,
    channels: new Map(),
    requestedChannels: channels,
    state: "connecting",
    isInitiator: false,
    neg: newNegotiationState(false),
  };
  ctx.peers.set(peerId, entry);
  ctx.updatePeers();

  pc.ondatachannel = (ev: { channel: RTCDataChannelLike }) => {
    setupDataChannel({
      peerId,
      dc: ev.channel,
      peers: ctx.peers,
      frames$: ctx.frames$,
    });
    entry.channels.set(ev.channel.label, ev.channel);
  };

  return entry;
}

export function handleConnect(ctx: SignalingContext, frame: StarfishFrame): void {
  const peerId = frame.header.from;
  if (!peerId) return;

  const channels: string[] = (frame.payload?.channels as string[]) ?? DEFAULT_CHANNELS;
  ensureAnswererEntry(ctx, peerId, channels);
}

export async function handleOffer(ctx: SignalingContext, frame: StarfishFrame): Promise<void> {
  const peerId = frame.header.from;
  if (!peerId) return;

  const entry = ensureAnswererEntry(ctx, peerId, DEFAULT_CHANNELS);
  const { pc, neg } = entry;
  const sdp = (frame.payload as any).sdp;

  // Perfect negotiation (spec §18.3): detect an offer collision and let only the
  // polite peer roll back its own in-flight offer. The impolite peer ignores the
  // incoming offer, so the two sides never deadlock.
  const readyForOffer =
    !neg.makingOffer && (pc.signalingState === "stable" || neg.isSettingRemoteAnswerPending);
  const offerCollision = !readyForOffer;

  neg.ignoreOffer = !neg.polite && offerCollision;
  if (neg.ignoreOffer) return;

  if (offerCollision) {
    await pc.setLocalDescription({ type: "rollback", sdp: "" });
  }

  await pc.setRemoteDescription({ type: "offer", sdp });

  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);

  const sessionName = ctx.requireSession();
  ctx.connection.send({
    header: {
      id: nextId("rtc"),
      resource: "rtc",
      method: "answer",
      kind: "event",
      session: sessionName,
      to: peerId,
    },
    payload: { sdp: answer.sdp },
  });
}

export async function handleAnswer(ctx: SignalingContext, frame: StarfishFrame): Promise<void> {
  const peerId = frame.header.from;
  if (!peerId) return;

  const entry = ctx.peers.get(peerId);
  if (!entry) return;

  entry.neg.isSettingRemoteAnswerPending = true;
  try {
    await entry.pc.setRemoteDescription({
      type: "answer",
      sdp: (frame.payload as any).sdp,
    });
  } finally {
    entry.neg.isSettingRemoteAnswerPending = false;
  }
}

export async function handleIce(ctx: SignalingContext, frame: StarfishFrame): Promise<void> {
  const peerId = frame.header.from;
  if (!peerId) return;

  const entry = ctx.peers.get(peerId);
  if (!entry) return;

  try {
    await entry.pc.addIceCandidate((frame.payload as any).candidate);
  } catch (err) {
    // A candidate for an offer we ignored (glare) is expected to fail; swallow it.
    if (!entry.neg.ignoreOffer) throw err;
  }
}

export function handleConnected(ctx: SignalingContext, frame: StarfishFrame): void {
  const peerId = frame.header.from;
  if (!peerId) return;

  const entry = ctx.peers.get(peerId);
  if (!entry) return;

  entry.state = "connected";
  ctx.updatePeers();
}

export function handleDisconnected(ctx: SignalingContext, frame: StarfishFrame): void {
  const peerId = frame.header.from;
  if (!peerId) return;

  const entry = ctx.peers.get(peerId);
  if (!entry) return;

  entry.pc.close();
  ctx.peers.delete(peerId);
  ctx.updatePeers();
}

export const SIGNALING_HANDLERS: Record<
  string,
  (ctx: SignalingContext, frame: StarfishFrame) => void
> = {
  connect: handleConnect,
  offer: handleOffer,
  answer: handleAnswer,
  ice: handleIce,
  connected: handleConnected,
  disconnected: handleDisconnected,
};
