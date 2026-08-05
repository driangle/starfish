import { describe, it, expect } from "vitest";
import { RTC } from "./rtc.js";
import { Media } from "./media.js";
import type { RTCOptions, StarfishFrame, RemoteStream } from "./types.js";
import type { Topics } from "./topics.js";
import {
  createMockPeerConnection,
  createMockDataChannel,
  createMockSession,
  createMockStream,
  createMockTrack,
} from "./rtc.test-helpers.js";

/**
 * Two-peer end-to-end: peer A shares a topic-scoped track and peer B receives it
 * as a tagged RemoteStream. Uses two real RTC + Media instances wired through an
 * in-memory signaling relay (WS control plane) and a bridged control DataChannel
 * (for `media.map`); the encoded media track is delivered by triggering the
 * receiver's `ontrack`, which real WebRTC would do after renegotiation.
 */

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

type MockPc = ReturnType<typeof createMockPeerConnection>;

// A relay connection: routes RTC signaling frames to the other side's rtc.handleFrame,
// stamping `from` with this side's id (as a real server would).
function relayConnection(selfId: string) {
  const conn: any = {
    clientId: selfId,
    _peer: null as RTC | null,
    send(frame: StarfishFrame) {
      const routed: StarfishFrame = {
        ...frame,
        header: { ...frame.header, from: selfId },
      };
      queueMicrotask(() => conn._peer?.handleFrame(routed));
    },
  };
  return conn;
}

// Bridge the initiator's control DataChannel to the responder: deliver the
// responder-side channel via ondatachannel and cross-wire send ↔ onmessage.
function bridgeControlChannel(pcInitiator: MockPc, pcResponder: MockPc) {
  const initiatorControl = pcInitiator._channels.get("starfish.control")!;
  const responderControl = createMockDataChannel("starfish.control");

  initiatorControl.send = (data: string) => responderControl._triggerMessage(data);
  responderControl.send = (data: string) => initiatorControl._triggerMessage(data);

  initiatorControl._triggerOpen();
  responderControl._triggerOpen();
  pcResponder._triggerDataChannel(responderControl);
}

describe("Media e2e — two peers exchange a track", () => {
  it("peer A shares a topic-scoped stream, peer B receives it as a RemoteStream", async () => {
    const pcA = createMockPeerConnection();
    const pcB = createMockPeerConnection();

    const connA = relayConnection("A");
    const connB = relayConnection("B");
    const sessionA = createMockSession();
    const sessionB = createMockSession();

    const rtcOptsA: RTCOptions = { peerConnectionFactory: () => pcA };
    const rtcOptsB: RTCOptions = { peerConnectionFactory: () => pcB };
    const rtcA = new RTC(connA as any, sessionA, rtcOptsA);
    const rtcB = new RTC(connB as any, sessionB, rtcOptsB);
    connA._peer = rtcB;
    connB._peer = rtcA;

    const noopTopics = {
      subscribe: async () => ({}) as StarfishFrame,
      unsubscribe: async () => {},
    } as unknown as Topics;
    const mediaA = new Media({
      rtc: rtcA,
      session: sessionA,
      connection: connA as any,
      topics: noopTopics,
    });
    const mediaB = new Media({
      rtc: rtcB,
      session: sessionB,
      connection: connB as any,
      topics: noopTopics,
    });

    // Client dispatch: RTC data-channel frames flow into Media.handleFrame.
    rtcA.frames$.subscribe((f) => mediaA.handleFrame(f));
    rtcB.frames$.subscribe((f) => mediaB.handleFrame(f));

    // --- Establish the peer connection via the signaling relay ---
    await rtcA.connect("B");
    await flush();

    bridgeControlChannel(pcA, pcB);
    pcA._triggerConnectionState("connected");
    pcB._triggerConnectionState("connected");
    await flush();

    expect(rtcA.isPeerConnected("B")).toBe(true);
    expect(rtcB.isPeerConnected("A")).toBe(true);

    // --- Peer B is a subscriber of the "stage" media topic (server topic/peers) ---
    mediaA.handleFrame({
      header: { id: "tp", resource: "topic", method: "peers", kind: "event", topic: "stage" },
      payload: { subscribers: ["B"] },
    });

    // --- Peer A shares a topic-scoped stream ---
    const received: RemoteStream[] = [];
    mediaB.streamAdded$.subscribe((rs) => received.push(rs));

    const track = createMockTrack("video", "track-1");
    const stream = createMockStream([track], "stage-stream");
    mediaA.share(stream, { topic: "stage" });
    await flush();

    // A added the track to its pc toward B.
    expect(pcA._senders).toHaveLength(1);

    // The encoded track arrives at B (real WebRTC ontrack after renegotiation).
    // Its "stage" tag below proves the media.map reached B over the bridged control channel.
    pcB._triggerTrack([stream], track);

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ peerId: "A", topic: "stage" });
    expect(received[0].stream.id).toBe("stage-stream");

    expect(mediaB.remote$.value).toHaveLength(1);
    expect(mediaB.remote$.value[0]).toMatchObject({ peerId: "A", topic: "stage" });
  });
});
