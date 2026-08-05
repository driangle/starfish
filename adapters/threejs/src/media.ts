import type {
  MediaStreamLike,
  ShareOptions,
  Publication,
  RemoteStream,
  ClientInfo,
  ReadonlyObservable,
  Unsubscribe,
} from "@driangle/starfish-client";
import type { MediaOptions, RemoteTexture } from "./types.js";
import {
  videoTextureFactory,
  applyVideoTexture,
  type RemoteTextureFactory,
  type RemoteTextureHandle,
} from "./media-texture.js";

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

type RemoteTextureCallback = (texture: RemoteTexture) => void;

/**
 * Three.js-friendly wrapper over the SDK media plane (RFC 0001). Shares local
 * camera/canvas, auto-links RTC to peers so media has a path, and turns inbound
 * remote streams into `THREE.VideoTexture`-backed {@link RemoteTexture} objects
 * ready to drop onto a material.
 */
export class StarfishMedia {
  private readonly client: MediaCapableClient;
  private readonly textureFactory: RemoteTextureFactory;
  private readonly autoConnect: boolean;
  private readonly entries = new Map<
    string,
    { texture: RemoteTexture; handle: RemoteTextureHandle }
  >();
  private readonly addedCbs = new Set<RemoteTextureCallback>();
  private readonly removedCbs = new Set<RemoteTextureCallback>();
  private readonly linked = new Set<string>();
  private subscriptions: Unsubscribe[] = [];
  private started = false;

  constructor(opts: {
    client: MediaCapableClient;
    media: MediaOptions | boolean;
    textureFactory?: RemoteTextureFactory;
  }) {
    this.client = opts.client;
    const three = typeof opts.media === "object" ? opts.media.three : undefined;
    this.textureFactory = opts.textureFactory ?? videoTextureFactory(three);
    this.autoConnect = typeof opts.media === "object" ? (opts.media.autoConnect ?? true) : true;
  }

  /** Wire up inbound streams and peer auto-linking. @internal Driven by `StarfishThree.start()`. */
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

  /** Tear down subscriptions and dispose every texture. @internal Driven by `StarfishThree.stop()`. */
  stop(): void {
    for (const unsub of this.subscriptions) unsub();
    this.subscriptions = [];
    for (const { handle } of this.entries.values()) handle.dispose();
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

  /** Capture a canvas (defaults to the WebGL canvas) via `captureStream` and share it. */
  shareCanvas(opts?: ShareOptions & { canvas?: unknown; fps?: number }): Publication {
    const canvas = (opts?.canvas ?? this.defaultCanvas()) as {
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

  /** All current remote textures, one per inbound stream. */
  remoteTextures(): RemoteTexture[] {
    return [...this.entries.values()].map((e) => e.texture);
  }

  /** The first remote texture from `peerId`, or `undefined`. */
  remoteTexture(peerId: string): RemoteTexture | undefined {
    for (const { texture } of this.entries.values()) {
      if (texture.peerId === peerId) return texture;
    }
    return undefined;
  }

  /** Iterate over every remote texture — handy inside the render loop. */
  eachRemoteTexture(fn: RemoteTextureCallback): void {
    for (const { texture } of this.entries.values()) fn(texture);
  }

  /** Called when a remote texture arrives. Returns an unsubscribe function. */
  onRemoteTexture(cb: RemoteTextureCallback): Unsubscribe {
    this.addedCbs.add(cb);
    for (const { texture } of this.entries.values()) cb(texture);
    return () => this.addedCbs.delete(cb);
  }

  /** Called when a remote texture ends (stream stopped or peer left). */
  onRemoteTextureEnded(cb: RemoteTextureCallback): Unsubscribe {
    this.removedCbs.add(cb);
    return () => this.removedCbs.delete(cb);
  }

  /**
   * Put a peer's video texture on a material's color map. Returns `true` if that
   * peer had a texture to apply.
   */
  applyToMaterial(peerId: string, material: unknown): boolean {
    const remote = this.remoteTexture(peerId);
    if (!remote) return false;
    applyVideoTexture(material, remote.texture);
    return true;
  }

  private add(rs: RemoteStream): void {
    const id = rs.stream.id;
    if (this.entries.has(id)) return;
    const handle = this.textureFactory(rs.stream);
    const texture: RemoteTexture = {
      peerId: rs.peerId,
      topic: rs.topic,
      stream: rs.stream,
      texture: handle.texture,
      video: handle.video,
    };
    this.entries.set(id, { texture, handle });
    for (const cb of this.addedCbs) cb(texture);
  }

  private remove(rs: RemoteStream): void {
    const entry = this.entries.get(rs.stream.id);
    if (!entry) return;
    this.entries.delete(rs.stream.id);
    entry.handle.dispose();
    for (const cb of this.removedCbs) cb(entry.texture);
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

  private defaultCanvas(): unknown {
    const doc = (globalThis as { document?: Document }).document;
    return doc?.querySelector("canvas") ?? null;
  }
}
