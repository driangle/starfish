import type {
  StarfishFrame,
  RTCPeerInfo,
  RemoteStream,
  ShareOptions,
  Publication,
  MediaStreamLike,
} from "./types.js";
import type { Connection } from "./connection.js";
import type { Session } from "./session.js";
import type { RTC } from "./rtc.js";
import type { Topics } from "./topics.js";
import type { ReadonlyObservable, EventStream } from "./emitter.js";
import { MediaPublisher, type ResolvedScope } from "./media-publisher.js";
import { MediaReceiver } from "./media-receiver.js";

/**
 * The realtime media plane (mesh topology, spec §18). Clients `share` a
 * `MediaStream` scoped to the whole session, a subset of peers, or a topic, and
 * receive remote streams tagged `{ peerId, topic }`. Renegotiation and glare are
 * handled by the RTC layer (§18.3).
 *
 * This is a thin facade over {@link MediaPublisher} (outbound) and
 * {@link MediaReceiver} (inbound); it wires membership churn from `rtcPeers$` to
 * both and routes control frames.
 */
export class Media {
  private publisher: MediaPublisher;
  private receiver: MediaReceiver;
  private topics: Topics;
  private mediaSubscriptions = new Set<string>();
  private connectedPeers = new Set<string>();

  constructor(opts: { rtc: RTC; session: Session; connection: Connection; topics: Topics }) {
    this.topics = opts.topics;
    this.publisher = new MediaPublisher(opts.rtc, opts.session, opts.connection);
    this.receiver = new MediaReceiver(opts.rtc);
    opts.rtc.rtcPeers$.subscribe((peers) => this.handlePeersChange(peers));
  }

  /** Builds the media plane when RTC is enabled (§18); returns null otherwise. */
  static create(
    rtc: RTC | null,
    session: Session,
    connection: Connection,
    topics: Topics,
  ): Media | null {
    return rtc ? new Media({ rtc, session, connection, topics }) : null;
  }

  /** Reactive list of inbound remote streams. */
  get remote$(): ReadonlyObservable<RemoteStream[]> {
    return this.receiver.remote$;
  }

  /** Emits when a remote stream is first surfaced. */
  get streamAdded$(): EventStream<RemoteStream> {
    return this.receiver.streamAdded$;
  }

  /** Emits when a remote stream ends or its peer disconnects. */
  get streamEnded$(): EventStream<RemoteStream> {
    return this.receiver.streamEnded$;
  }

  /** Share a local stream. Omit `opts` (or both fields) to share to the whole session. */
  share(stream: MediaStreamLike, opts?: ShareOptions): Publication {
    return this.publisher.share(stream, resolveScope(opts));
  }

  /** Declare interest in a media topic. Reuses data-topic subscription authority (§18.3). */
  async subscribe(topic: string): Promise<void> {
    await this.topics.subscribe(topic);
    this.mediaSubscriptions.add(topic);
  }

  async unsubscribe(topic: string): Promise<void> {
    // Mirror subscribe(): mutate the local set only after the await resolves, so
    // the tracked set reflects confirmed server state on both sides.
    await this.topics.unsubscribe(topic);
    this.mediaSubscriptions.delete(topic);
  }

  /** Handle control-plane frames relevant to media (`media.map`, `topic/peers`). */
  handleFrame(frame: StarfishFrame): void {
    const { resource, method } = frame.header;
    if (resource === "media" && method === "map") {
      this.receiver.handleMediaMap(frame);
    } else if (resource === "topic" && method === "peers" && frame.header.topic) {
      const subscribers = (frame.payload?.subscribers as string[]) ?? [];
      this.publisher.setTopicSubscribers(frame.header.topic, subscribers);
    }
  }

  private handlePeersChange(peers: RTCPeerInfo[]): void {
    const now = new Set(peers.filter((p) => p.state === "connected").map((p) => p.peerId));

    for (const peerId of now) {
      if (!this.connectedPeers.has(peerId)) this.publisher.onPeerConnected(peerId);
    }
    for (const peerId of this.connectedPeers) {
      if (!now.has(peerId)) {
        this.publisher.onPeerDisconnected(peerId);
        this.receiver.onPeerDisconnected(peerId);
      }
    }

    this.connectedPeers = now;
  }
}

function resolveScope(opts?: ShareOptions): ResolvedScope {
  if (opts?.topic) return { kind: "topic", topic: opts.topic };
  if (opts?.to) return { kind: "audience", to: opts.to };
  return { kind: "session" };
}
