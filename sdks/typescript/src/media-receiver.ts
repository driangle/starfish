import type { StarfishFrame, RemoteTrackEvent, RemoteStream } from "./types.js";
import type { RTC } from "./rtc.js";
import { Observable, EventStream } from "./emitter.js";

/**
 * Owns the inbound side of the media plane: surfaces remote tracks as
 * `RemoteStream { peerId, topic, stream }`, tags them from `media.map` (which may
 * arrive before or after the track — eventual consistency, §18.4), and exposes
 * the reactive `streamAdded$` / `streamEnded$` event streams plus a `remote$` list.
 */
export class MediaReceiver {
  /** peerId → streamId → topic (from inbound `media.map`). */
  private trackTopics = new Map<string, Map<string, string | null>>();
  /** `${peerId}::${streamId}` → RemoteStream. */
  private remote = new Map<string, RemoteStream>();

  readonly remote$ = new Observable<RemoteStream[]>([]);
  /** Emits when a remote stream is first surfaced. */
  readonly streamAdded$ = new EventStream<RemoteStream>();
  /** Emits when a remote stream ends or its peer disconnects. */
  readonly streamEnded$ = new EventStream<RemoteStream>();

  constructor(rtc: RTC) {
    rtc.remoteTracks$.subscribe((ev) => this.handleRemoteTrack(ev));
  }

  /** Apply a `media.map` control frame: record tags and retag surfaced streams. */
  handleMediaMap(frame: StarfishFrame): void {
    const peerId = frame.header.from;
    if (!peerId) return;

    const tracks =
      (frame.payload?.tracks as Array<{ streamId?: string; topic?: string | null }>) ?? [];
    let map = this.trackTopics.get(peerId);
    if (!map) {
      map = new Map();
      this.trackTopics.set(peerId, map);
    }

    for (const t of tracks) {
      if (!t.streamId) continue;
      const topic = t.topic ?? null;
      map.set(t.streamId, topic);

      const remoteStream = this.remote.get(key(peerId, t.streamId));
      if (remoteStream && remoteStream.topic !== topic) {
        remoteStream.topic = topic;
        this.emit();
      }
    }
  }

  onPeerDisconnected(peerId: string): void {
    for (const [k, remoteStream] of this.remote) {
      if (remoteStream.peerId === peerId) {
        this.remote.delete(k);
        this.streamEnded$.emit(remoteStream);
      }
    }
    this.trackTopics.delete(peerId);
    this.emit();
  }

  private handleRemoteTrack(ev: RemoteTrackEvent): void {
    const stream = ev.streams[0];
    if (!stream) return;

    const k = key(ev.peerId, stream.id);
    if (this.remote.has(k)) return; // additional track on a stream we already surface

    const topic = this.trackTopics.get(ev.peerId)?.get(stream.id) ?? null;
    const remoteStream: RemoteStream = { peerId: ev.peerId, topic, stream };
    this.remote.set(k, remoteStream);

    ev.track.onended = () => this.removeRemote(k);

    this.emit();
    this.streamAdded$.emit(remoteStream);
  }

  private removeRemote(k: string): void {
    const remoteStream = this.remote.get(k);
    if (!remoteStream) return;
    this.remote.delete(k);
    this.emit();
    this.streamEnded$.emit(remoteStream);
  }

  private emit(): void {
    this.remote$.set([...this.remote.values()]);
  }
}

function key(peerId: string, streamId: string): string {
  return `${peerId}::${streamId}`;
}
