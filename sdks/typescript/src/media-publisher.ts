import type {
  StarfishFrame,
  Publication,
  MediaStreamLike,
  MediaStreamTrackLike,
  RTCRtpSenderLike,
} from "./types.js";
import type { Connection } from "./connection.js";
import type { Session } from "./session.js";
import type { RTC } from "./rtc.js";
import { TopicRegistrar } from "./media-topic-registrar.js";
import { nextId } from "./id.js";

const CONTROL_CHANNEL = "starfish.control";

/** Declarative audience for a publication (spec §18.1). */
export type ResolvedScope =
  { kind: "session" } | { kind: "audience"; to: string[] } | { kind: "topic"; topic: string };

interface PublicationState {
  id: string;
  stream: MediaStreamLike;
  scope: ResolvedScope;
  /** Per-peer senders from `pc.addTrack`, so we can replace/remove them later. */
  senders: Map<string, RTCRtpSenderLike[]>;
}

/**
 * Owns the outbound side of the media plane: local publications, scope → peer
 * resolution, per-peer track attachment, `media.map` tagging, and re-applying
 * publications as membership changes. Scope resolution is declarative
 * (`resolveTargets`), leaving room for a future SFU topology strategy.
 */
export class MediaPublisher {
  private publications = new Map<string, PublicationState>();
  private topicSubscribers = new Map<string, Set<string>>();
  private registrar: TopicRegistrar;

  constructor(
    private rtc: RTC,
    private session: Session,
    private connection: Connection,
  ) {
    this.registrar = new TopicRegistrar(session, connection);
  }

  share(stream: MediaStreamLike, scope: ResolvedScope): Publication {
    const pub: PublicationState = { id: nextId("pub"), stream, scope, senders: new Map() };
    this.publications.set(pub.id, pub);

    // Register publisher interest so the server delivers the topic/peers map to
    // us even though we don't subscribe to our own topic (§17.2 / §18.3).
    if (scope.kind === "topic") this.registrar.add(scope.topic);

    for (const peerId of this.resolveTargets(scope)) {
      this.applyToPeer(pub, peerId);
    }

    // Audience peers we aren't connected to yet: open a pc best-effort; the churn
    // handler adds the track once the connection is established.
    if (scope.kind === "audience") {
      for (const peerId of scope.to) {
        if (!this.rtc.hasPeer(peerId)) this.rtc.connect(peerId).catch(() => {});
      }
    }

    return {
      id: pub.id,
      setEnabled: (enabled: boolean) => {
        for (const track of pub.stream.getTracks()) track.enabled = enabled;
      },
      replaceTrack: async (track: MediaStreamTrackLike) => {
        for (const senders of pub.senders.values()) {
          for (const sender of senders) await sender.replaceTrack(track);
        }
      },
      stop: () => this.unshare(pub),
    };
  }

  /** A topic's subscriber set changed (`topic/peers`): reconcile topic publications. */
  setTopicSubscribers(topic: string, subscribers: string[]): void {
    this.topicSubscribers.set(topic, new Set(subscribers));
    for (const pub of this.publications.values()) {
      if (pub.scope.kind === "topic" && pub.scope.topic === topic) this.reconcile(pub);
    }
  }

  onPeerConnected(peerId: string): void {
    for (const pub of this.publications.values()) {
      const targets = new Set(this.resolveTargets(pub.scope));
      if (targets.has(peerId) && !pub.senders.has(peerId)) this.applyToPeer(pub, peerId);
    }
  }

  onPeerDisconnected(peerId: string): void {
    for (const pub of this.publications.values()) pub.senders.delete(peerId);
  }

  private unshare(pub: PublicationState): void {
    const peerIds = [...pub.senders.keys()];
    for (const peerId of peerIds) this.removeFromPeer(pub, peerId);
    for (const track of pub.stream.getTracks()) track.stop();
    this.publications.delete(pub.id);
    // Withdraw publisher interest once the last publication on the topic stops,
    // and drop the now-irrelevant cached subscriber set (§17.2).
    if (pub.scope.kind === "topic" && this.registrar.remove(pub.scope.topic)) {
      this.topicSubscribers.delete(pub.scope.topic);
    }
    for (const peerId of peerIds) this.sendMediaMap(peerId);
  }

  private resolveTargets(scope: ResolvedScope): string[] {
    switch (scope.kind) {
      case "session":
        return this.rtc.getConnectedPeerIds();
      case "audience":
        return scope.to.filter((peerId) => this.rtc.isPeerConnected(peerId));
      case "topic": {
        const subscribers = this.topicSubscribers.get(scope.topic);
        return subscribers
          ? [...subscribers].filter((peerId) => this.rtc.isPeerConnected(peerId))
          : [];
      }
    }
  }

  private reconcile(pub: PublicationState): void {
    const desired = new Set(this.resolveTargets(pub.scope));
    for (const peerId of desired) {
      if (!pub.senders.has(peerId)) this.applyToPeer(pub, peerId);
    }
    for (const peerId of [...pub.senders.keys()]) {
      if (!desired.has(peerId)) this.removeFromPeer(pub, peerId);
    }
  }

  private applyToPeer(pub: PublicationState, peerId: string): void {
    const pc = this.rtc.getPeerConnection(peerId);
    if (!pc || pub.senders.has(peerId)) return;
    const senders = pub.stream.getTracks().map((track) => pc.addTrack(track, pub.stream));
    pub.senders.set(peerId, senders);
    this.sendMediaMap(peerId);
  }

  private removeFromPeer(pub: PublicationState, peerId: string): void {
    const senders = pub.senders.get(peerId);
    if (!senders) return;
    const pc = this.rtc.getPeerConnection(peerId);
    if (pc) for (const sender of senders) pc.removeTrack(sender);
    pub.senders.delete(peerId);
    this.sendMediaMap(peerId);
  }

  /** Send the current track↔topic map for everything shared with `peerId` (§18.4). */
  private sendMediaMap(peerId: string): void {
    const tracks: Array<{ streamId: string; topic: string | null }> = [];
    for (const pub of this.publications.values()) {
      if (pub.senders.has(peerId)) {
        tracks.push({
          streamId: pub.stream.id,
          topic: pub.scope.kind === "topic" ? pub.scope.topic : null,
        });
      }
    }

    const sessionName = this.session.current;
    if (!sessionName) return;

    const frame: StarfishFrame = {
      header: {
        id: nextId("media"),
        resource: "media",
        method: "map",
        kind: "event",
        session: sessionName,
        from: this.connection.clientId ?? undefined,
        to: peerId,
      },
      payload: { tracks },
    };

    try {
      this.rtc.sendToPeer(peerId, CONTROL_CHANNEL, frame);
    } catch {
      // Control channel not open yet; the map re-sends on the next track change.
    }
  }
}
