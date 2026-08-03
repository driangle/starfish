import {
  StarfishError,
  type StarfishFrame,
  type StarfishClientOptions,
  type JoinOptions,
  type SaveOptions,
  type DataResult,
  type DataSubscribeOptions,
  type EventFilter,
  type ClientInfo,
  type ConnectionState,
  type HeaderOptions,
  type PublishOptions,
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
import { Data } from "./data.js";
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
  private _data: Data;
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
    this._data = new Data(this.connection, this._session);
    this._pool = new Pool(this.connection);
    // Route an inbound frame to internal controllers (in order) before user
    // listeners, so a handler reading reactive state sees this frame's effect (M16).
    const dispatch = (frame: StarfishFrame): void => {
      this._session.handleFrame(frame);
      this._topics.handleFrame(frame);
      this._messaging.handleFrame(frame);
      this._presence.handleFrame(frame);
      this._data.handleFrame(frame);
      this._media?.handleFrame(frame);
      this._pool.handleFrame(frame);
      this._events.dispatch(frame);
    };
    this.scheduledDelivery = new ScheduledDelivery(this.clock, dispatch);
    this.scheduledDelivery.bind(this.connection, this._rtc);
    bindConnectionLifecycle(this.connection, this.heartbeat, this.clock);
  }
  get connection$(): ReadonlyObservable<ConnectionState> {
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
  async joinProject(project: string, options?: JoinProjectOptions): Promise<StarfishFrame> {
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
  get clients$(): ReadonlyObservable<ClientInfo[]> {
    return this._session.clients$;
  }
  get peers$(): ReadonlyObservable<ClientInfo[]> {
    return this._session.peers$;
  }
  async join(session: string, options?: JoinOptions): Promise<StarfishFrame> {
    return this._session.join(session, options);
  }
  leave(): void {
    this._presence.clear();
    this._pool.clear();
    this._rtc?.closeAll();
    this._session.leave();
  }
  async subscribe(
    topic: string,
    callback?: (frame: StarfishFrame) => void,
  ): Promise<StarfishFrame> {
    return this._topics.subscribe(topic, callback);
  }
  async unsubscribe(topic: string): Promise<void> {
    return this._topics.unsubscribe(topic);
  }
  publish(topic: string, payload: any, options?: PublishOptions): void {
    this._topics.publish(topic, payload, options);
  }
  topic$(topic: string): EventStream<StarfishFrame> {
    return this._topics.topic$(topic);
  }
  send(to: string | string[], payload: any, options?: HeaderOptions): void {
    this._messaging.send(to, payload, options);
  }
  get messages$(): EventStream<StarfishFrame> {
    return this._messaging.messages$;
  }
  messagesFrom$(peerId: string): EventStream<StarfishFrame> {
    return this._messaging.messagesFrom$(peerId);
  }
  broadcast(payload: any, options?: HeaderOptions): void {
    this._messaging.broadcast(payload, options);
  }
  get presence(): Presence {
    return this._presence;
  }
  get pool(): Pool {
    return this._pool;
  }
  get presence$(): ReadonlyObservable<Map<string, any>> {
    return this._presence.presence$;
  }
  async save(options: SaveOptions): Promise<DataResult> {
    return this._data.save(options);
  }
  async get(options: { key: string; scope: "self" | "session" }): Promise<DataResult> {
    return this._data.get(options);
  }
  get changed$(): EventStream<DataResult> {
    return this._data.changed$;
  }
  key$(key: string): EventStream<DataResult> {
    return this._data.key$(key);
  }
  async subscribeData(options: DataSubscribeOptions): Promise<void> {
    return this._data.subscribe(options);
  }
  unsubscribeData(options?: DataSubscribeOptions): void {
    this._data.unsubscribe(options);
  }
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
  /** The realtime media plane (§18). Throws if RTC is not enabled. */
  get media(): Media {
    this.rtcOrThrow();
    return this._media as Media;
  }
  /** Escape hatch: the live RTCPeerConnection for a peer (null if none exists). */
  getPeerConnection(peerId: string): RTCPeerConnectionLike | null {
    return this._rtc?.getPeerConnection(peerId) ?? null;
  }
  events$(filter?: EventFilter): EventStream<StarfishFrame> {
    return this._events.events$(filter);
  }
  on(callback: (frame: StarfishFrame) => void): Unsubscribe {
    return this._events.subscribe(callback);
  }
}
