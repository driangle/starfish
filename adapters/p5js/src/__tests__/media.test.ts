import { describe, it, expect, vi, beforeEach } from "vitest";
import { StarfishMedia } from "../media.js";
import { resolveRtcOptions } from "../rtc-options.js";
import type { RemoteVideoFactory } from "../media-video.js";
import { Observable, EventStream } from "@driangle/starfish-client";
import type { RemoteStream, ClientInfo, MediaStreamLike } from "@driangle/starfish-client";

function stream(id: string): MediaStreamLike {
  return { id, getTracks: () => [] };
}

function createMockClient(clientId: string | null = "client-m") {
  const peers$ = new Observable<ClientInfo[]>([]);
  const streamEvents = new EventStream<RemoteStream>();
  const endedEvents = new EventStream<RemoteStream>();

  const media = {
    share: vi.fn((s: MediaStreamLike, opts?: unknown) => ({ id: "pub-" + s.id, opts })),
    subscribe: vi.fn(async () => {}),
    unsubscribe: vi.fn(async () => {}),
    on: vi.fn((event: "stream" | "streamended", cb: (s: RemoteStream) => void) =>
      event === "stream" ? streamEvents.subscribe(cb) : endedEvents.subscribe(cb),
    ),
  };

  return {
    clientId,
    peers$,
    connectRTC: vi.fn(async () => {}),
    media,
    _streamEvents: streamEvents,
    _endedEvents: endedEvents,
  };
}

/** Fake factory so tests don't need a DOM. Records created/removed handles. */
function fakeVideoFactory(): RemoteVideoFactory & { removed: string[] } {
  const removed: string[] = [];
  const factory = ((s: MediaStreamLike) => ({
    element: { kind: "mediaElement", id: s.id },
    video: { kind: "video", id: s.id },
    remove: () => removed.push(s.id),
  })) as RemoteVideoFactory & { removed: string[] };
  factory.removed = removed;
  return factory;
}

function createMedia(
  client: ReturnType<typeof createMockClient>,
  videoFactory: RemoteVideoFactory,
) {
  const media = new StarfishMedia({ client: client as never, media: true, videoFactory });
  media.start();
  return media;
}

describe("StarfishMedia", () => {
  let client: ReturnType<typeof createMockClient>;
  let factory: ReturnType<typeof fakeVideoFactory>;
  let media: StarfishMedia;

  beforeEach(() => {
    client = createMockClient();
    factory = fakeVideoFactory();
    media = createMedia(client, factory);
  });

  describe("share", () => {
    it("delegates to client.media.share", () => {
      const s = stream("s1");
      media.share(s, { topic: "stage" });
      expect(client.media.share).toHaveBeenCalledWith(s, { topic: "stage" });
    });

    it("shareCanvas captures the provided canvas and shares it", () => {
      const captured = stream("canvas-cap");
      const canvas = { captureStream: vi.fn(() => captured) };
      media.shareCanvas({ canvas, fps: 30, topic: "art" });
      expect(canvas.captureStream).toHaveBeenCalledWith(30);
      expect(client.media.share).toHaveBeenCalledWith(captured, { canvas, fps: 30, topic: "art" });
    });

    it("shareCanvas throws when no canvas is available", () => {
      expect(() => media.shareCanvas()).toThrow(/captureStream/);
    });
  });

  describe("remote streams", () => {
    it("wraps an incoming stream into a draw-ready RemoteVideo", () => {
      client._streamEvents.emit({ peerId: "peer-1", topic: "stage", stream: stream("s1") });

      const videos = media.remoteVideos();
      expect(videos).toHaveLength(1);
      expect(videos[0].peerId).toBe("peer-1");
      expect(videos[0].topic).toBe("stage");
      expect(videos[0].element).toEqual({ kind: "mediaElement", id: "s1" });
      expect(videos[0].video).toEqual({ kind: "video", id: "s1" });
    });

    it("remoteVideo(peerId) returns that peer's video", () => {
      client._streamEvents.emit({ peerId: "peer-1", topic: null, stream: stream("s1") });
      client._streamEvents.emit({ peerId: "peer-2", topic: null, stream: stream("s2") });

      expect(media.remoteVideo("peer-2")?.stream.id).toBe("s2");
      expect(media.remoteVideo("nobody")).toBeUndefined();
    });

    it("removes the video and its DOM element when the stream ends", () => {
      const s = stream("s1");
      client._streamEvents.emit({ peerId: "peer-1", topic: null, stream: s });
      expect(media.remoteVideos()).toHaveLength(1);

      client._endedEvents.emit({ peerId: "peer-1", topic: null, stream: s });

      expect(media.remoteVideos()).toHaveLength(0);
      expect(factory.removed).toContain("s1");
    });

    it("does not duplicate a stream that arrives twice", () => {
      const s = stream("s1");
      client._streamEvents.emit({ peerId: "peer-1", topic: null, stream: s });
      client._streamEvents.emit({ peerId: "peer-1", topic: null, stream: s });
      expect(media.remoteVideos()).toHaveLength(1);
    });
  });

  describe("callbacks", () => {
    it("onRemoteVideo fires for new streams and replays existing ones", () => {
      const seen: string[] = [];
      client._streamEvents.emit({ peerId: "peer-1", topic: null, stream: stream("s1") });

      media.onRemoteVideo((v) => seen.push(v.stream.id)); // replays s1
      client._streamEvents.emit({ peerId: "peer-2", topic: null, stream: stream("s2") });

      expect(seen).toEqual(["s1", "s2"]);
    });

    it("onRemoteVideoEnded fires when a stream ends", () => {
      const ended: string[] = [];
      media.onRemoteVideoEnded((v) => ended.push(v.stream.id));
      const s = stream("s1");
      client._streamEvents.emit({ peerId: "peer-1", topic: null, stream: s });
      client._endedEvents.emit({ peerId: "peer-1", topic: null, stream: s });
      expect(ended).toEqual(["s1"]);
    });
  });

  describe("auto-linking (glare avoidance)", () => {
    it("dials only peers with a larger id, skipping self", () => {
      client.peers$.set([
        { id: "client-a" },
        { id: "client-m" },
        { id: "client-z" },
      ] as ClientInfo[]);

      // "client-m" < "client-z" → dial; "client-m" > "client-a" → wait; self skipped.
      expect(client.connectRTC).toHaveBeenCalledTimes(1);
      expect(client.connectRTC).toHaveBeenCalledWith("client-z");
    });

    it("dials each peer only once across emissions", () => {
      client.peers$.set([{ id: "client-z" }] as ClientInfo[]);
      client.peers$.set([{ id: "client-z" }] as ClientInfo[]);
      expect(client.connectRTC).toHaveBeenCalledTimes(1);
    });

    it("does not auto-link when autoConnect is false", () => {
      const c = createMockClient();
      const m = new StarfishMedia({
        client: c as never,
        media: { autoConnect: false },
        videoFactory: fakeVideoFactory(),
      });
      m.start();
      c.peers$.set([{ id: "client-z" }] as ClientInfo[]);
      expect(c.connectRTC).not.toHaveBeenCalled();
    });
  });

  describe("stop", () => {
    it("removes all videos and ignores later events", () => {
      client._streamEvents.emit({ peerId: "peer-1", topic: null, stream: stream("s1") });
      media.stop();

      expect(media.remoteVideos()).toHaveLength(0);
      expect(factory.removed).toContain("s1");

      client._streamEvents.emit({ peerId: "peer-2", topic: null, stream: stream("s2") });
      expect(media.remoteVideos()).toHaveLength(0);
    });
  });
});

describe("resolveRtcOptions", () => {
  it("returns undefined when media is off", () => {
    expect(resolveRtcOptions(undefined)).toBeUndefined();
    expect(resolveRtcOptions(false)).toBeUndefined();
  });

  it("uses an injected factory and forwards iceServers", () => {
    const factory = vi.fn();
    const iceServers = [{ urls: "stun:stun.example.com" }];
    expect(resolveRtcOptions({ factory, iceServers })).toEqual({ factory, iceServers });
  });

  it("returns undefined for media:true when no RTCPeerConnection global exists", () => {
    // Node test environment has no RTCPeerConnection.
    expect(resolveRtcOptions(true)).toBeUndefined();
  });
});
