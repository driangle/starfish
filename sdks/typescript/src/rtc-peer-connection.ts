import type {
  StarfishFrame,
  RTCOptions,
  RTCPeerConnectionLike,
  RTCDataChannelLike,
  RemoteTrackEvent,
  NegotiationState,
  PeerEntry,
} from "./types.js";
import type { Connection } from "./connection.js";
import type { Session } from "./session.js";
import { nextId } from "./id.js";
import { EventStream } from "./emitter.js";
import { MAX_RTC_CONTROL_SIZE, MAX_RTC_STREAM_SIZE } from "./limits.js";
import { resolvePeerConnectionFactory } from "./peer-connection-factory.js";

export const CHANNEL_CONFIGS: Record<string, { label: string; opts: any }> = {
  control: { label: "starfish.control", opts: { ordered: true } },
  stream: {
    label: "starfish.stream",
    opts: { ordered: false, maxRetransmits: 0 },
  },
  state: { label: "starfish.state", opts: { ordered: true } },
};

/**
 * Fresh perfect-negotiation state. The `polite` peer yields on an offer
 * collision; by convention the connection initiator is impolite (spec §18.3).
 */
export function newNegotiationState(isInitiator: boolean): NegotiationState {
  return {
    polite: !isInitiator,
    makingOffer: false,
    ignoreOffer: false,
    isSettingRemoteAnswerPending: false,
  };
}

export const CHANNEL_SIZE_LIMITS: Record<string, number> = {
  "starfish.control": MAX_RTC_CONTROL_SIZE,
  "starfish.stream": MAX_RTC_STREAM_SIZE,
  "starfish.state": MAX_RTC_CONTROL_SIZE,
};

export function createPeerConnection(opts: {
  peerId: string;
  connection: Connection;
  session: Session;
  rtcOptions: RTCOptions;
  peers: Map<string, PeerEntry>;
  frames$: EventStream<StarfishFrame>;
  remoteTracks$: EventStream<RemoteTrackEvent>;
  updatePeers: () => void;
}): RTCPeerConnectionLike {
  const { peerId, connection, session, rtcOptions, peers, remoteTracks$, updatePeers } = opts;

  const config = rtcOptions.iceServers ? { iceServers: rtcOptions.iceServers } : undefined;

  const pc = resolvePeerConnectionFactory(rtcOptions)(config);

  // Perfect-negotiation offer path (spec §18.3). Only fires for *re*negotiation:
  // the `stable` guard skips it during the initial handshake (which sends its own
  // offer from RTC.connect), so we never emit a duplicate offer.
  pc.onnegotiationneeded = async () => {
    const entry = peers.get(peerId);
    if (!entry) return;
    const neg = entry.neg;
    if (neg.makingOffer || pc.signalingState !== "stable") return;

    const sessionName = session.current;
    if (!sessionName) return;

    try {
      neg.makingOffer = true;
      const offer = await pc.createOffer();
      if (pc.signalingState !== "stable") return;
      await pc.setLocalDescription(offer);
      connection.send({
        header: {
          id: nextId("rtc"),
          resource: "rtc",
          method: "offer",
          kind: "event",
          session: sessionName,
          to: peerId,
        },
        payload: { sdp: offer.sdp },
      });
    } catch {
      // Renegotiation retries on the next negotiationneeded; nothing to do here.
    } finally {
      neg.makingOffer = false;
    }
  };

  pc.ontrack = (ev) => {
    remoteTracks$.emit({ peerId, streams: ev.streams, track: ev.track });
  };

  pc.onicecandidate = (ev) => {
    if (!ev.candidate) return;
    const sessionName = session.current;
    if (!sessionName) return;

    connection.send({
      header: {
        id: nextId("rtc"),
        resource: "rtc",
        method: "ice",
        kind: "event",
        session: sessionName,
        to: peerId,
      },
      payload: { candidate: ev.candidate },
    });
  };

  pc.onconnectionstatechange = () => {
    const entry = peers.get(peerId);
    if (!entry) return;

    const state = pc.connectionState;
    if (state === "connected") {
      entry.state = "connected";
      updatePeers();
      const sessionName = session.current;
      if (sessionName) {
        connection.send({
          header: {
            id: nextId("rtc"),
            resource: "rtc",
            method: "connected",
            kind: "event",
            session: sessionName,
            to: peerId,
          },
        });
      }
    } else if (state === "failed") {
      entry.state = "failed";
      updatePeers();
      const sessionName = session.current;
      if (sessionName) {
        connection.send({
          header: {
            id: nextId("rtc"),
            resource: "rtc",
            method: "disconnected",
            kind: "event",
            session: sessionName,
            to: peerId,
          },
          payload: { reason: "ice_failed" },
        });
      }
      entry.pc.close();
      peers.delete(peerId);
      updatePeers();
    } else if (state === "disconnected" || state === "closed") {
      entry.pc.close();
      peers.delete(peerId);
      updatePeers();
    }
  };

  return pc;
}

export function setupDataChannel(opts: {
  peerId: string;
  dc: RTCDataChannelLike;
  peers: Map<string, PeerEntry>;
  frames$: EventStream<StarfishFrame>;
}): void {
  const { peerId, dc, peers, frames$ } = opts;

  dc.onmessage = (ev) => {
    const data = typeof ev.data === "string" ? ev.data : String(ev.data);
    const limit = CHANNEL_SIZE_LIMITS[dc.label] ?? MAX_RTC_CONTROL_SIZE;
    const size = new TextEncoder().encode(data).byteLength;
    if (size > limit) return;

    const frame: StarfishFrame = JSON.parse(data);
    // Tag the transport locally so topic receivers can enforce §17 validation.
    // Never serialized onto the wire (see StarfishHeader.transport).
    frame.header.transport = "rtc";
    frames$.emit(frame);
  };

  dc.onclose = () => {
    const entry = peers.get(peerId);
    if (entry) {
      entry.channels.delete(dc.label);
    }
  };
}
