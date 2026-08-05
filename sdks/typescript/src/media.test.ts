import { describe, it, expect, vi, beforeEach } from "vitest";
import { RTC } from "./rtc.js";
import { Media } from "./media.js";
import type { RTCOptions, StarfishFrame, RemoteStream } from "./types.js";
import type { Topics } from "./topics.js";
import {
  createMockPeerConnection,
  createMockConnection,
  createMockSession,
  createMockStream,
  createMockTrack,
} from "./rtc.test-helpers.js";

type MockPc = ReturnType<typeof createMockPeerConnection>;

const flush = () => new Promise((r) => setTimeout(r, 0));

function topicPeersFrame(topic: string, subscribers: string[]): StarfishFrame {
  return {
    header: { id: "tp", resource: "topic", method: "peers", kind: "event", topic },
    payload: { subscribers },
  };
}

function mediaMapFrame(
  from: string,
  tracks: Array<{ streamId: string; topic: string | null }>,
): StarfishFrame {
  return {
    header: { id: "mm", resource: "media", method: "map", kind: "event", from },
    payload: { tracks },
  };
}

describe("Media", () => {
  let connection: ReturnType<typeof createMockConnection>;
  let session: ReturnType<typeof createMockSession>;
  let rtc: RTC;
  let media: Media;
  let topics: Topics;
  let pcsByPeer: Map<string, MockPc>;
  let nextPc: MockPc;

  beforeEach(() => {
    connection = createMockConnection();
    session = createMockSession();
    pcsByPeer = new Map();
    nextPc = createMockPeerConnection();
    const rtcOptions: RTCOptions = {
      peerConnectionFactory: () => nextPc,
    };
    rtc = new RTC(connection, session, rtcOptions);
    topics = {
      subscribe: vi.fn().mockResolvedValue({}),
      unsubscribe: vi.fn().mockResolvedValue(undefined),
    } as unknown as Topics;
    media = new Media({ rtc, session, connection, topics });
  });

  async function connectPeer(peerId: string): Promise<MockPc> {
    nextPc = createMockPeerConnection();
    await rtc.connect(peerId);
    const pc = nextPc;
    pcsByPeer.set(peerId, pc);
    pc._channels.get("starfish.control")!._triggerOpen();
    pc._triggerConnectionState("connected");
    return pc;
  }

  function lastMediaMap(pc: MockPc): StarfishFrame | undefined {
    const control = pc._channels.get("starfish.control")!;
    const sendMock = control.send as unknown as ReturnType<typeof vi.fn>;
    const calls = sendMock.mock.calls;
    for (let i = calls.length - 1; i >= 0; i--) {
      const frame = JSON.parse(calls[i][0] as string) as StarfishFrame;
      if (frame.header.resource === "media" && frame.header.method === "map") return frame;
    }
    return undefined;
  }

  describe("share — scope resolution", () => {
    it("session scope adds the track to every connected peer and sends media.map", async () => {
      const pcA = await connectPeer("peer_a");
      const pcB = await connectPeer("peer_b");

      const stream = createMockStream([createMockTrack("video")], "cam");
      media.share(stream);

      expect(pcA._senders).toHaveLength(1);
      expect(pcB._senders).toHaveLength(1);

      const map = lastMediaMap(pcA)!;
      expect(map.payload!.tracks).toEqual([{ streamId: "cam", topic: null }]);
    });

    it("audience scope only shares to the listed peers", async () => {
      const pcA = await connectPeer("peer_a");
      const pcB = await connectPeer("peer_b");

      media.share(createMockStream(), { to: ["peer_a"] });

      expect(pcA._senders).toHaveLength(1);
      expect(pcB._senders).toHaveLength(0);
    });

    it("topic scope shares only to topic subscribers and tags the map", async () => {
      const pcA = await connectPeer("peer_a");
      const pcB = await connectPeer("peer_b");

      media.handleFrame(topicPeersFrame("stage", ["peer_a"]));
      media.share(createMockStream([createMockTrack("video")], "stage-cam"), {
        topic: "stage",
      });

      expect(pcA._senders).toHaveLength(1);
      expect(pcB._senders).toHaveLength(0);

      const map = lastMediaMap(pcA)!;
      expect(map.payload!.tracks).toEqual([{ streamId: "stage-cam", topic: "stage" }]);
    });
  });

  describe("Publication handle", () => {
    it("setEnabled toggles enabled on all tracks", async () => {
      await connectPeer("peer_a");
      const track = createMockTrack("video");
      const pub = media.share(createMockStream([track]));

      pub.setEnabled(false);
      expect(track.enabled).toBe(false);
      pub.setEnabled(true);
      expect(track.enabled).toBe(true);
    });

    it("replaceTrack swaps the outgoing track on every sender without renegotiating", async () => {
      const pc = await connectPeer("peer_a");
      const pub = media.share(createMockStream([createMockTrack("video")]));
      const sender = pc._senders[0];

      const replacement = createMockTrack("video");
      await pub.replaceTrack(replacement);

      expect(sender.replaceTrack).toHaveBeenCalledWith(replacement);
    });

    it("stop removes tracks from all peers and stops them", async () => {
      const pc = await connectPeer("peer_a");
      const track = createMockTrack("video");
      const pub = media.share(createMockStream([track]));
      expect(pc._senders).toHaveLength(1);

      pub.stop();

      expect(pc._senders).toHaveLength(0);
      expect(track.stop).toHaveBeenCalled();
    });
  });

  describe("receiving remote media", () => {
    it("surfaces an inbound track as a RemoteStream via event and remote$", async () => {
      const pc = await connectPeer("peer_a");
      media.handleFrame(mediaMapFrame("peer_a", [{ streamId: "s1", topic: "stage" }]));

      const events: RemoteStream[] = [];
      media.streamAdded$.subscribe((rs) => events.push(rs));

      const track = createMockTrack("video");
      const stream = createMockStream([track], "s1");
      pc._triggerTrack([stream], track);

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ peerId: "peer_a", topic: "stage" });
      expect(events[0].stream.id).toBe("s1");
      expect(media.remote$.value).toHaveLength(1);
    });

    it("retags a remote stream when media.map arrives after the track", async () => {
      const pc = await connectPeer("peer_a");

      const track = createMockTrack("video");
      const stream = createMockStream([track], "s1");
      pc._triggerTrack([stream], track);
      expect(media.remote$.value[0].topic).toBeNull();

      media.handleFrame(mediaMapFrame("peer_a", [{ streamId: "s1", topic: "stage" }]));
      expect(media.remote$.value[0].topic).toBe("stage");
    });

    it("emits streamended and drops the stream when the peer disconnects", async () => {
      const pc = await connectPeer("peer_a");
      const track = createMockTrack("video");
      pc._triggerTrack([createMockStream([track], "s1")], track);
      expect(media.remote$.value).toHaveLength(1);

      const ended: RemoteStream[] = [];
      media.streamEnded$.subscribe((rs) => ended.push(rs));

      pc._triggerConnectionState("disconnected");

      expect(ended).toHaveLength(1);
      expect(ended[0].peerId).toBe("peer_a");
      expect(media.remote$.value).toHaveLength(0);
    });

    it("emits streamended when the inbound track ends", async () => {
      const pc = await connectPeer("peer_a");
      const track = createMockTrack("video");
      pc._triggerTrack([createMockStream([track], "s1")], track);

      const ended: RemoteStream[] = [];
      media.streamEnded$.subscribe((rs) => ended.push(rs));

      track.onended?.({});

      expect(ended).toHaveLength(1);
      expect(media.remote$.value).toHaveLength(0);
    });
  });

  describe("membership churn", () => {
    it("applies an existing session publication to a peer that connects later", async () => {
      await connectPeer("peer_a");
      media.share(createMockStream([createMockTrack("video")], "cam"));

      const pcB = await connectPeer("peer_b");

      expect(pcB._senders).toHaveLength(1);
      const map = lastMediaMap(pcB)!;
      expect(map.payload!.tracks).toEqual([{ streamId: "cam", topic: null }]);
    });

    it("adds a topic publication to a new subscriber and removes it when they unsubscribe", async () => {
      const pc = await connectPeer("peer_a");
      media.share(createMockStream([createMockTrack("video")], "stage-cam"), {
        topic: "stage",
      });
      // Not yet a subscriber → no track.
      expect(pc._senders).toHaveLength(0);

      media.handleFrame(topicPeersFrame("stage", ["peer_a"]));
      expect(pc._senders).toHaveLength(1);

      media.handleFrame(topicPeersFrame("stage", []));
      expect(pc._senders).toHaveLength(0);
    });
  });

  describe("subscribe", () => {
    it("delegates to the topics subscription authority", async () => {
      await media.subscribe("stage");
      expect(topics.subscribe).toHaveBeenCalledWith("stage");

      await media.unsubscribe("stage");
      expect(topics.unsubscribe).toHaveBeenCalledWith("stage");
    });
  });

  describe("publisher registration (§17.2)", () => {
    function topicIntents(method: "register" | "unregister"): StarfishFrame[] {
      return connection.sentFrames.filter(
        (f) => f.header.resource === "topic" && f.header.method === method,
      );
    }

    it("registers publisher interest when sharing on a topic", () => {
      media.share(createMockStream([createMockTrack("video")], "cam"), { topic: "stage" });

      const registers = topicIntents("register");
      expect(registers).toHaveLength(1);
      expect(registers[0].header).toMatchObject({
        resource: "topic",
        method: "register",
        kind: "request",
        session: "test-session",
        topic: "stage",
      });
    });

    it("does not register for session or audience scope", () => {
      media.share(createMockStream([createMockTrack("video")], "cam"));
      media.share(createMockStream([createMockTrack("video")], "cam2"), { to: ["peer_a"] });

      expect(topicIntents("register")).toHaveLength(0);
    });

    it("withdraws publisher interest when the topic publication stops", () => {
      const pub = media.share(createMockStream([createMockTrack("video")], "cam"), {
        topic: "stage",
      });
      pub.stop();

      const unregisters = topicIntents("unregister");
      expect(unregisters).toHaveLength(1);
      expect(unregisters[0].header).toMatchObject({ method: "unregister", topic: "stage" });
    });

    it("registers once for two publications on the same topic and unregisters after the last stops", () => {
      const a = media.share(createMockStream([createMockTrack("video")], "cam-a"), {
        topic: "stage",
      });
      const b = media.share(createMockStream([createMockTrack("video")], "cam-b"), {
        topic: "stage",
      });
      expect(topicIntents("register")).toHaveLength(1);

      a.stop();
      expect(topicIntents("unregister")).toHaveLength(0);

      b.stop();
      expect(topicIntents("unregister")).toHaveLength(1);
    });
  });

  it("getPeerConnection returns the live pc", async () => {
    const pc = await connectPeer("peer_a");
    expect(rtc.getPeerConnection("peer_a")).toBe(pc);
    expect(rtc.getPeerConnection("nope")).toBeNull();
    await flush();
  });
});
