import { StarfishError, type StarfishFrame, type HeaderOptions } from "./types.js";
import type { Connection } from "./connection.js";
import type { Session } from "./session.js";
import type { RTC } from "./rtc.js";
import { selectTransport, type RTCState } from "./transport.js";
import { EventStream } from "./emitter.js";
import { nextId } from "./id.js";
import { requireRecipients } from "./identifiers.js";

export class Messaging {
  private connection: Connection;
  private session: Session;
  private rtc: RTC | null;

  readonly messages$ = new EventStream<StarfishFrame>();
  private peerStreams = new Map<string, EventStream<StarfishFrame>>();

  constructor(connection: Connection, session: Session, rtc: RTC | null = null) {
    this.connection = connection;
    this.session = session;
    this.rtc = rtc;
  }

  handleFrame(frame: StarfishFrame): void {
    if (frame.header.resource === "message" && frame.header.method === "message") {
      this.messages$.emit(frame);
    }
  }

  messagesFrom$<T = Record<string, unknown>>(peerId: string): EventStream<StarfishFrame<T>> {
    let filtered = this.peerStreams.get(peerId);
    if (!filtered) {
      // Memoize per peer for stable identity (mirrors topic$/keyChanges$). `.filter()`
      // binds to messages$ lazily and reference-counted, so any number of
      // subscribers to this peer share a single upstream listener that is torn
      // down when the last one leaves.
      filtered = this.messages$.filter((frame) => frame.header.from === peerId);
      this.peerStreams.set(peerId, filtered);
    }
    // Callers opt into the payload type per call; the memoized stream is untyped
    // internally (a single stream serves every T requested for this peer).
    return filtered as unknown as EventStream<StarfishFrame<T>>;
  }

  /**
   * Send a direct message to one or more peers. `to` accepts a bare id or an
   * array as an ergonomic shorthand for the common single-recipient case; the
   * media plane's `ShareOptions.to` is always an array because sharing to one
   * peer is rare. The divergence is deliberate.
   */
  send(to: string | string[], payload: unknown, options?: HeaderOptions): void {
    const sessionName = this.requireSession();
    requireRecipients(to, "send to");
    const frame: StarfishFrame = {
      header: {
        id: nextId("send"),
        resource: "message",
        method: "send",
        kind: "request",
        session: sessionName,
        to,
        ...(options?.delivery && { delivery: options.delivery }),
        ...(options?.priority && { priority: options.priority }),
        ...(options?.ttl && { ttl: options.ttl }),
        ...(options?.execAt !== undefined && { execAt: options.execAt }),
        ...(options?.meta && { meta: options.meta }),
      },
      // The transport treats the payload opaquely; the public input is `unknown`,
      // so narrow to the frame's payload shape here.
      payload: payload as Record<string, unknown>,
    };

    const decision = selectTransport(frame, options?.delivery, this.rtcState());

    if (decision.transport === "rtc") {
      const channel = this.rtcChannelForDelivery(options?.delivery);
      for (const peerId of decision.peers) {
        this.rtc!.sendToPeer(peerId, channel, frame);
      }
    } else {
      this.connection.send(frame);
    }
  }

  broadcast(payload: unknown, options?: HeaderOptions): void {
    const sessionName = this.requireSession();
    const frame: StarfishFrame = {
      header: {
        id: nextId("bcast"),
        resource: "session",
        method: "broadcast",
        kind: "request",
        session: sessionName,
        ...(options?.delivery && { delivery: options.delivery }),
        ...(options?.priority && { priority: options.priority }),
        ...(options?.ttl && { ttl: options.ttl }),
        ...(options?.execAt !== undefined && { execAt: options.execAt }),
        ...(options?.meta && { meta: options.meta }),
      },
      // The transport treats the payload opaquely; the public input is `unknown`,
      // so narrow to the frame's payload shape here.
      payload: payload as Record<string, unknown>,
    };

    // Broadcast always goes via WS (spec: unless RTC mesh enabled, which we don't support yet)
    this.connection.send(frame);
  }

  private rtcState(): RTCState | null {
    if (!this.rtc) return null;
    const rtc = this.rtc;
    return {
      isPeerConnected: (peerId) => rtc.isPeerConnected(peerId),
      getConnectedPeerIds: () => rtc.getConnectedPeerIds(),
      getTopicPeers: () => [],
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
