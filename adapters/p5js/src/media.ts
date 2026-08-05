import type {
  MediaStreamLike,
  ShareOptions,
  Publication,
  RemoteStream,
  ClientInfo,
  ReadonlyObservable,
  Unsubscribe,
} from "@driangle/starfish-client";
import type { MediaOptions, RemoteVideo, P5Instance } from "./types.js";
import { domVideoFactory, type RemoteVideoFactory, type RemoteVideoHandle } from "./media-video.js";

/** The slice of `StarfishClient` the media plane needs — keeps this module testable. */
interface MediaPlane {
  share(stream: MediaStreamLike, opts?: ShareOptions): Publication;
  subscribe(topic: string): Promise<void>;
  unsubscribe(topic: string): Promise<void>;
  readonly streamAdded$: { subscribe(cb: (s: RemoteStream) => void): Unsubscribe };
  readonly streamEnded$: { subscribe(cb: (s: RemoteStream) => void): Unsubscribe };
}

interface MediaCapableClient {
  readonly clientId: string | null;
  readonly peers$: ReadonlyObservable<ClientInfo[]>;
  connectRTC(peerId: string): Promise<void>;
  getMedia(): MediaPlane | null;
}

type RemoteVideoCallback = (video: RemoteVideo) => void;

/**
 * Creative-coder-friendly wrapper over the SDK media plane (RFC 0001). Shares
 * local camera/canvas, auto-links RTC to peers so media has a path, and turns
 * inbound remote streams into draw-ready {@link RemoteVideo} objects.
 */
export class StarfishMedia {
  private readonly client: MediaCapableClient;
  private readonly p5?: P5Instance;
  private readonly videoFactory: RemoteVideoFactory;
  private readonly autoConnect: boolean;
  private readonly entries = new Map<string, { video: RemoteVideo; handle: RemoteVideoHandle }>();
  private readonly addedCbs = new Set<RemoteVideoCallback>();
  private readonly removedCbs = new Set<RemoteVideoCallback>();
  private readonly linked = new Set<string>();
  private subscriptions: Unsubscribe[] = [];
  private started = false;

  constructor(opts: {
    client: MediaCapableClient;
    media: MediaOptions | boolean;
    p5?: P5Instance;
    videoFactory?: RemoteVideoFactory;
  }) {
    this.client = opts.client;
    this.p5 = opts.p5;
    this.videoFactory = opts.videoFactory ?? domVideoFactory(opts.p5);
    this.autoConnect = typeof opts.media === "object" ? (opts.media.autoConnect ?? true) : true;
  }

  /** Wire up inbound streams and (optionally) peer auto-linking. @internal Driven by `StarfishP5.start()`. */
  start(): void {
    if (this.started) return;
    this.started = true;
    const media = this.client.getMedia()!;
    this.subscriptions.push(media.streamAdded$.subscribe((rs) => this.add(rs)));
    this.subscriptions.push(media.streamEnded$.subscribe((rs) => this.remove(rs)));
    if (this.autoConnect) {
      this.subscriptions.push(this.client.peers$.subscribe((peers) => this.autoLink(peers)));
    }
  }

  /** Tear down subscriptions and remove every remote `<video>` from the DOM. @internal Driven by `StarfishP5.stop()`. */
  stop(): void {
    for (const unsub of this.subscriptions) unsub();
    this.subscriptions = [];
    for (const { handle } of this.entries.values()) handle.remove();
    this.entries.clear();
    this.linked.clear();
    this.started = false;
  }

  /** Share a local stream. Omit `opts` to share to the whole session. */
  share(stream: MediaStreamLike, opts?: ShareOptions): Publication {
    return this.client.getMedia()!.share(stream, opts);
  }

  /** Get the camera (and/or mic) via `getUserMedia` and share it. */
  async shareCamera(opts?: ShareOptions & { constraints?: unknown }): Promise<Publication> {
    const md = (globalThis as { navigator?: { mediaDevices?: any } }).navigator?.mediaDevices;
    if (!md?.getUserMedia) throw new Error("getUserMedia is not available in this environment.");
    const constraints = opts?.constraints ?? { video: true, audio: true };
    const stream = (await md.getUserMedia(constraints)) as MediaStreamLike;
    return this.share(stream, opts);
  }

  /** Capture a canvas (defaults to the sketch canvas) via `captureStream` and share it. */
  shareCanvas(opts?: ShareOptions & { canvas?: unknown; fps?: number }): Publication {
    const canvas = (opts?.canvas ?? this.sketchCanvas()) as {
      captureStream?: (fps?: number) => MediaStreamLike;
    } | null;
    if (!canvas?.captureStream) throw new Error("No canvas with captureStream() to share.");
    return this.share(canvas.captureStream(opts?.fps), opts);
  }

  /** Declare interest in a media topic so topic-scoped streams reach this client. */
  subscribeTopic(topic: string): Promise<void> {
    return this.client.getMedia()!.subscribe(topic);
  }

  unsubscribeTopic(topic: string): Promise<void> {
    return this.client.getMedia()!.unsubscribe(topic);
  }

  /** All current remote videos, one per inbound stream. */
  remoteVideos(): RemoteVideo[] {
    return [...this.entries.values()].map((e) => e.video);
  }

  /** The first remote video from `peerId`, or `undefined`. */
  remoteVideo(peerId: string): RemoteVideo | undefined {
    for (const { video } of this.entries.values()) {
      if (video.peerId === peerId) return video;
    }
    return undefined;
  }

  /** Iterate over every remote video — handy inside `draw()`. */
  eachRemoteVideo(fn: RemoteVideoCallback): void {
    for (const { video } of this.entries.values()) fn(video);
  }

  /** Called when a remote video arrives. Returns an unsubscribe function. */
  onRemoteVideo(cb: RemoteVideoCallback): Unsubscribe {
    this.addedCbs.add(cb);
    for (const { video } of this.entries.values()) cb(video);
    return () => this.addedCbs.delete(cb);
  }

  /** Called when a remote video ends (stream stopped or peer left). */
  onRemoteVideoEnded(cb: RemoteVideoCallback): Unsubscribe {
    this.removedCbs.add(cb);
    return () => this.removedCbs.delete(cb);
  }

  private add(rs: RemoteStream): void {
    const id = rs.stream.id;
    if (this.entries.has(id)) return;
    const handle = this.videoFactory(rs.stream);
    const video: RemoteVideo = {
      peerId: rs.peerId,
      topic: rs.topic,
      stream: rs.stream,
      element: handle.element,
      video: handle.video,
    };
    this.entries.set(id, { video, handle });
    for (const cb of this.addedCbs) cb(video);
  }

  private remove(rs: RemoteStream): void {
    const entry = this.entries.get(rs.stream.id);
    if (!entry) return;
    this.entries.delete(rs.stream.id);
    entry.handle.remove();
    for (const cb of this.removedCbs) cb(entry.video);
  }

  private autoLink(peers: ClientInfo[]): void {
    const selfId = this.client.clientId;
    if (!selfId) return;
    for (const peer of peers) {
      if (peer.id === selfId || this.linked.has(peer.id)) continue;
      this.linked.add(peer.id);
      // Only the smaller id dials, so the two sides don't collide (glare).
      if (selfId < peer.id) void this.client.connectRTC(peer.id).catch(() => {});
    }
  }

  private sketchCanvas(): unknown {
    if (this.p5?.canvas) return this.p5.canvas;
    const doc = (globalThis as { document?: Document }).document;
    return doc?.querySelector("canvas") ?? null;
  }
}
