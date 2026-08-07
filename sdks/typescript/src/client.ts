import {
  StarfishError,
  type StarfishFrame,
  type StarfishClientOptions,
  type JoinOptions,
  type JoinResult,
  type EventFilter,
  type ClientInfo,
  type ConnectionState,
  type RTCPeerInfo,
  type RTCPeerConnectionLike,
} from "./types.js";
import { Connection } from "./connection.js";
import { Heartbeat } from "./heartbeat.js";
import { Clock } from "./clock.js";
import { Events } from "./events.js";
import { Session } from "./session.js";
import { Topics } from "./topics.js";
import { Messaging } from "./messaging.js";
import { Presence } from "./presence.js";
import { State } from "./state.js";
import { RTC } from "./rtc.js";
import { Media } from "./media.js";
import { Pool } from "./pool.js";
import { joinProject, type JoinProjectOptions } from "./join-project.js";
import { EventStream, type ReadonlyObservable, type Unsubscribe } from "./emitter.js";
import { ScheduledDelivery } from "./scheduled-delivery.js";
import { bindConnectionLifecycle } from "./connection-lifecycle.js";

export class StarfishClient {
  private connection: Connection;
  private heartbeat: Heartbeat;
  private _events: Events;
  private _session: Session;
  private _topics: Topics;
  private _messaging: Messaging;
  private _presence: Presence;
  private _state: State;
  private _rtc: RTC | null;
  private _media: Media | null;
  private _pool: Pool;
  private scheduledDelivery: ScheduledDelivery;

  readonly clock: Clock;

  constructor(options: StarfishClientOptions) {
    this.connection = new Connection(options);
    this.heartbeat = new Heartbeat(this.connection);
    this.clock = new Clock(this.connection);
    this._events = new Events();
    this._session = new Session(this.connection);
    this._rtc = options.rtc ? new RTC(this.connection, this._session, options.rtc) : null;
    this._topics = new Topics(this.connection, this._session, this._rtc);
    this._media = Media.create(this._rtc, this._session, this.connection, this._topics);
    this._messaging = new Messaging(this.connection, this._session, this._rtc);
    this._presence = new Presence(this.connection, this._session);
    this._state = new State(this.connection, this._session);
    this._pool = new Pool(this.connection);
    // Route an inbound frame to internal controllers (in order) before user
    // listeners, so a handler reading reactive state sees this frame's effect (M16).
    const dispatch = (frame: StarfishFrame): void => {
      this._session.handleFrame(frame);
      this._topics.handleFrame(frame);
      this._messaging.handleFrame(frame);
      this._presence.handleFrame(frame);
      this._state.handleFrame(frame);
      this._media?.handleFrame(frame);
      this._pool.handleFrame(frame);
      this._events.dispatch(frame);
    };
    this.scheduledDelivery = new ScheduledDelivery(this.clock, dispatch);
    this.scheduledDelivery.bind(this.connection, this._rtc);
    bindConnectionLifecycle(this.connection, this.heartbeat, this.clock);
  }
  /** Reactive connection state (`disconnected`/`connecting`/`connected`/`reconnecting`). */
  get connectionState$(): ReadonlyObservable<ConnectionState> {
    return this.connection.state$;
  }
  get clientId(): string | null {
    return this.connection.clientId;
  }
  get project(): string | null {
    return this.connection.project;
  }
  async connect(project?: string): Promise<void> {
    if (project !== undefined) this.connection.setProject(project); // declares project at handshake (§3.5.1)
    await this.connection.connect();
  }
  async joinProject(project: string, options?: JoinProjectOptions): Promise<JoinResult> {
    return joinProject(this, project, options);
  }
  async disconnect(): Promise<void> {
    this.heartbeat.stop();
    this.scheduledDelivery.clear();
    this._presence.clear();
    this._pool.clear();
    this._rtc?.closeAll();
    await this.connection.disconnect();
  }
  /** Everyone in the session, including this client. Use {@link peers$} to exclude self. */
  get clients$(): ReadonlyObservable<ClientInfo[]> {
    return this._session.clients$;
  }
  /** Everyone in the session except this client. Use {@link clients$} to include self. */
  get peers$(): ReadonlyObservable<ClientInfo[]> {
    return this._session.peers$;
  }
  /**
   * Enter a session (§6). Named `join` for sessions and `enter` for pools
   * ({@link Pool.enter}) — the verbs are deliberately distinct because a session
   * is a place you occupy while a pool is a matchmaking queue you enter and leave.
   */
  async join(session: string, options?: JoinOptions): Promise<JoinResult> {
    return this._session.join(session, options);
  }
  leave(): void {
    this._presence.clear();
    this._pool.clear();
    this._rtc?.closeAll();
    this._session.leave();
  }
  /**
   * The pub/sub topic plane (§8). Reach subscribe/unsubscribe/publish and the
   * memoized `topic$` streams through it: `client.topics.subscribe(...)`,
   * `client.topics.publish(...)`, `client.topics.topic$(...)`.
   */
  get topics(): Topics {
    return this._topics;
  }
  /**
   * The direct + broadcast messaging plane (§7). Reach send/broadcast and the
   * `messages$` / `messagesFrom$` streams through it: `client.messaging.send(...)`,
   * `client.messaging.broadcast(...)`, `client.messaging.messages$`.
   */
  get messaging(): Messaging {
    return this._messaging;
  }
  get presence(): Presence {
    return this._presence;
  }
  get pool(): Pool {
    return this._pool;
  }
  get presence$(): ReadonlyObservable<Map<string, unknown>> {
    return this._presence.presence$;
  }
  /**
   * The durable shared-state store (§12). Reach set/get, per-key subscriptions,
   * and the `changes$` / `keyChanges$` streams through it: `client.state.set(...)`,
   * `client.state.get(...)`, `client.state.subscribe(...)`.
   */
  get state(): State {
    return this._state;
  }
  // ── RTC / media plane (§18) ────────────────────────────────────────────────
  // RTC is optional (enabled via `rtc` options). One convention for the disabled
  // case: accessors return `null` (`getMedia`, `rtcPeers$`, `getPeerConnection`),
  // while action methods (`connectRTC`, `disconnectRTC`) throw `RTC_NOT_ENABLED` —
  // reads never surprise, but acting on a disabled subsystem is a programming error.
  private rtcOrThrow(): RTC {
    if (this._rtc) return this._rtc;
    throw new StarfishError("RTC_NOT_ENABLED", "RTC is not enabled. Set rtc options.");
  }
  get rtcPeers$(): ReadonlyObservable<RTCPeerInfo[]> | null {
    return this._rtc?.rtcPeers$ ?? null;
  }
  async connectRTC(peerId: string, channels?: string[]): Promise<void> {
    return this.rtcOrThrow().connect(peerId, channels);
  }
  disconnectRTC(peerId: string): void {
    this.rtcOrThrow().disconnect(peerId);
  }
  /** The realtime media plane (§18), or `null` when RTC is not enabled. */
  getMedia(): Media | null {
    return this._media;
  }
  /** Escape hatch: the live RTCPeerConnection for a peer (null if none exists). */
  getPeerConnection(peerId: string): RTCPeerConnectionLike | null {
    return this._rtc?.getPeerConnection(peerId) ?? null;
  }
  events$(filter?: EventFilter): EventStream<StarfishFrame> {
    return this._events.events$(filter);
  }
  /** Subscribe to every inbound frame. Returns an unsubscribe handle. */
  onFrame(callback: (frame: StarfishFrame) => void): Unsubscribe {
    return this._events.subscribe(callback);
  }
}
