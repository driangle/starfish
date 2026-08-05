import {
  StarfishError,
  type StarfishFrame,
  type PublishOptions,
  type SubscribeResult,
} from "./types.js";
import type { Connection } from "./connection.js";
import type { Session } from "./session.js";
import type { RTC } from "./rtc.js";
import { selectTransport, type RTCState } from "./transport.js";
import { nextId } from "./id.js";
import { EventStream, type Unsubscribe } from "./emitter.js";
import { validateTopicName } from "./limits.js";

export class Topics {
  private connection: Connection;
  private session: Session;
  private rtc: RTC | null;
  private topicStreams = new Map<string, EventStream<StarfishFrame>>();
  private subscriptions = new Set<string>();
  private topicPeers = new Map<string, Set<string>>();
  // Teardown handles for callbacks wired via subscribe(topic, cb). Their lifetime
  // is tied to the topic subscription, so unsubscribe(topic) detaches them from
  // the memoized topic$ stream instead of leaking them there forever.
  private topicCallbacks = new Map<string, Set<Unsubscribe>>();

  constructor(connection: Connection, session: Session, rtc: RTC | null = null) {
    this.connection = connection;
    this.session = session;
    this.rtc = rtc;
  }

  async subscribe(
    topic: string,
    callback?: (frame: StarfishFrame) => void,
  ): Promise<SubscribeResult> {
    validateTopicName(topic);

    const sessionName = this.requireSession();
    const frame: StarfishFrame = {
      header: {
        id: nextId("sub"),
        resource: "topic",
        method: "subscribe",
        kind: "request",
        session: sessionName,
        topic,
      },
    };

    await this.connection.sendAndWait(frame);
    this.subscriptions.add(topic);

    if (callback) {
      const unsub = this.topic$(topic).subscribe(callback);
      let handles = this.topicCallbacks.get(topic);
      if (!handles) {
        handles = new Set();
        this.topicCallbacks.set(topic, handles);
      }
      handles.add(unsub);
    }

    return { topic };
  }

  async unsubscribe(topic: string): Promise<void> {
    const sessionName = this.requireSession();
    const frame: StarfishFrame = {
      header: {
        id: nextId("unsub"),
        resource: "topic",
        method: "unsubscribe",
        kind: "request",
        session: sessionName,
        topic,
      },
    };

    this.connection.send(frame);
    this.subscriptions.delete(topic);
    this.topicPeers.delete(topic);

    const handles = this.topicCallbacks.get(topic);
    if (handles) {
      for (const unsub of handles) unsub();
      this.topicCallbacks.delete(topic);
    }
  }

  publish(topic: string, payload: unknown, options?: PublishOptions): void {
    validateTopicName(topic);

    const sessionName = this.requireSession();
    const frame: StarfishFrame = {
      header: {
        id: nextId("pub"),
        resource: "topic",
        method: "publish",
        kind: "request",
        session: sessionName,
        topic,
        ...(options?.delivery && { delivery: options.delivery }),
        ...(options?.priority && { priority: options.priority }),
        ...(options?.ttl && { ttl: options.ttl }),
        ...(options?.execAt !== undefined && { execAt: options.execAt }),
        ...(options?.meta && { meta: options.meta }),
        ...(options?.retain && { retain: true }),
      },
      // The transport treats the payload opaquely (serialize + size-check); the
      // public input is `unknown`, so narrow to the frame's payload shape here.
      payload: payload as Record<string, unknown>,
    };

    // A retained publish must reach the server so it can cache the value (§8.4);
    // it is always sent over WS regardless of preferTransport. Otherwise pick a
    // transport as usual.
    const decision = options?.retain
      ? ({ transport: "ws" } as const)
      : selectTransport(frame, options?.delivery, this.rtcState());

    if (decision.transport === "rtc") {
      const channel = this.rtcChannelForDelivery(options?.delivery);
      for (const peerId of decision.peers) {
        this.rtc!.sendToPeer(peerId, channel, frame);
      }
    } else {
      this.connection.send(frame);
    }
  }

  topic$<T = Record<string, unknown>>(topic: string): EventStream<StarfishFrame<T>> {
    let stream = this.topicStreams.get(topic);
    if (!stream) {
      stream = new EventStream<StarfishFrame>();
      this.topicStreams.set(topic, stream);
    }
    // Callers opt into the payload type per call; the memoized stream is untyped
    // internally (a single stream serves every T requested for this topic).
    return stream as unknown as EventStream<StarfishFrame<T>>;
  }

  getTopicPeers(topic: string): string[] {
    const peers = this.topicPeers.get(topic);
    return peers ? Array.from(peers) : [];
  }

  handleFrame(frame: StarfishFrame): void {
    if (frame.header.resource !== "topic") return;

    if (frame.header.method === "peers" && frame.header.topic) {
      const subscribers: string[] = (frame.payload?.subscribers as string[]) ?? [];
      this.topicPeers.set(frame.header.topic, new Set(subscribers));
      return;
    }

    if (frame.header.method === "message" && frame.header.topic) {
      // Receiver-side validation: drop RTC messages for unsubscribed topics
      if (frame.header.transport === "rtc" && !this.subscriptions.has(frame.header.topic)) {
        return;
      }

      const stream = this.topicStreams.get(frame.header.topic);
      if (stream) {
        stream.emit(frame);
      }
    }
  }

  private rtcState(): RTCState | null {
    if (!this.rtc) return null;
    const rtc = this.rtc;
    const topicPeers = this.topicPeers;
    return {
      isPeerConnected: (peerId) => rtc.isPeerConnected(peerId),
      getConnectedPeerIds: () => rtc.getConnectedPeerIds(),
      getTopicPeers: (topic) => {
        const peers = topicPeers.get(topic);
        return peers ? Array.from(peers) : [];
      },
    };
  }

  private rtcChannelForDelivery(delivery?: { reliability?: string }): string {
    const reliability = delivery?.reliability ?? "reliable";
    return reliability === "unreliable" ? "starfish.stream" : "starfish.control";
  }

  private requireSession(): string {
    const session = this.session.current;
    if (!session) {
      throw new StarfishError("NO_SESSION", "Not in a session. Call join() first.");
    }
    return session;
  }
}
