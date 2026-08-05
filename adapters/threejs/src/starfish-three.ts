import { StarfishClient, type Unsubscribe } from "@driangle/starfish-client";
import type {
  StarfishThreeOptions,
  Peer,
  PoolOptions,
  PolicyPoolOptions,
  PoolMatchCallback,
} from "./types.js";
import { connectAndJoin } from "./connect.js";
import { createClient, wireClientState } from "./create-client.js";
import { PeerManager } from "./peer-manager.js";
import { StarfishMedia } from "./media.js";
import { PresenceThrottle } from "./presence-throttle.js";
import { SharedState } from "./shared-state.js";
import { PoolManager } from "./pool-manager.js";
import { TopicRouter } from "./topic-router.js";

const DEFAULT_THROTTLE_MS = 50;

/**
 * Starfish adapter for Three.js scenes. Only {@link on}/{@link onShared} may run
 * before {@link start} (buffered); other verbs need `await sf.start()` first.
 */
export class StarfishThree {
  readonly client: StarfishClient;
  private readonly options: StarfishThreeOptions;
  private peerManager: PeerManager;
  private _peers: Peer[] = [];
  private _connected = false;
  private started = false;
  private subscriptions: Unsubscribe[] = [];
  private readonly presence: PresenceThrottle;
  private readonly shared: SharedState;
  private readonly pools: PoolManager;
  private readonly topics: TopicRouter;
  private readonly _media: StarfishMedia | null;

  constructor(options: StarfishThreeOptions) {
    this.options = options;
    const throttleMs = options.presence?.throttleMs ?? DEFAULT_THROTTLE_MS;

    const { client, media } = createClient(options);
    this.client = client;
    this._media = media;

    this.peerManager = new PeerManager(options.peers ?? {});
    this.presence = new PresenceThrottle(throttleMs, (data) => this.client.presence.set(data));
    this.shared = new SharedState(
      () => this.client,
      () => this._connected,
    );
    this.pools = new PoolManager(() => this.client);
    this.topics = new TopicRouter(() => this.client);

    this.subscriptions = wireClientState(this.client, {
      onConnected: (connected) => (this._connected = connected),
      onPresence: (presence) =>
        (this._peers = this.peerManager.update(presence, this.client.clientId)),
    });
  }

  /** Connect and land in a session (named `session` or Project `policy`), then attach buffered subscriptions. Idempotent. */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    await connectAndJoin(this.client, this.options);
    this.shared.start();
    this.topics.start();
    this._media?.start();
  }

  /** Tear down every subscription and disconnect. */
  async stop(): Promise<void> {
    this._media?.stop();
    this.presence.stop();
    this.shared.stop();
    this.pools.stop();
    this.topics.stop();
    this.peerManager.dispose();
    this._peers = [];
    for (const unsub of this.subscriptions) unsub();
    this.subscriptions = [];
    this.started = false;
    await this.client.disconnect();
  }

  /** The realtime media plane, or `null` when `media` was not enabled. */
  get media(): StarfishMedia | null {
    return this._media;
  }

  /** Whether the realtime media plane is available (`media` was enabled). */
  get hasMedia(): boolean {
    return this._media !== null;
  }

  /** Whether the client is currently connected (poll this in the render loop). */
  get connected(): boolean {
    return this._connected;
  }

  /** This client's id, or `null` before the first connection. */
  get clientId(): string | null {
    return this.client.clientId;
  }

  /** A snapshot of the other clients in the session. */
  get peers(): Peer[] {
    return [...this._peers];
  }

  /** Run `fn` for each peer currently in the session. */
  eachPeer(fn: (peer: Peer) => void): void {
    for (const peer of this._peers) fn(peer);
  }

  /** Broadcast your presence (throttled). Requires a started client. */
  setPresence(data: Record<string, unknown>): void {
    this.presence.set(data);
  }

  /**
   * Subscribe to a topic (buffered until {@link start}). Returns an unsubscribe
   * that detaches just this callback. Optionally type the payload: `on<Move>(…)`.
   */
  on<T = unknown>(topic: string, cb: (payload: T, from: string) => void): Unsubscribe {
    return this.topics.on(topic, cb as (payload: unknown, from: string) => void);
  }

  /** Publish to a topic (reliable). Requires a started client. */
  emit(topic: string, payload: unknown): void {
    this.client.topics.publish(topic, payload);
  }

  /** Publish to a topic over unreliable RTC — ideal for high-frequency pose data. */
  stream(topic: string, payload: unknown): void {
    this.client.topics.publish(topic, payload, {
      delivery: {
        reliability: "unreliable",
        ordering: "unordered",
        preferTransport: "rtc",
      },
    });
  }

  /** Replace a session-scoped shared value (whole-value replace, not merge). */
  async setShared(key: string, value: unknown): Promise<void> {
    await this.client.state.set({ key, scope: "session", op: "replace", value });
  }

  /** Read a session-scoped shared value (cached; hydrated on first access). */
  getShared(key: string): unknown {
    return this.shared.get(key);
  }

  /**
   * Watch a session-scoped shared value (buffered until {@link start}). Returns
   * an unsubscribe that detaches just this watcher.
   */
  onShared(key: string, cb: (data: unknown) => void): Unsubscribe {
    return this.shared.watch(key, cb);
  }

  /** Legacy ad-hoc pool entry (client-named pool + config); implicit / non-lockdown Projects only. See {@link PoolOptions}. */
  async joinPool(
    pool: string,
    onMatch: PoolMatchCallback,
    options: PoolOptions = {},
  ): Promise<void> {
    await this.pools.join(pool, options, onMatch);
  }

  /** Policy-based pool entry: match through a declared policy, delivered via `onMatch` (no auto-join). Leave with `leavePool(policy)`. See {@link PolicyPoolOptions}. */
  async joinPolicy(
    policy: string,
    onMatch: PoolMatchCallback,
    options: PolicyPoolOptions = {},
  ): Promise<void> {
    await this.pools.joinByPolicy(policy, options, onMatch);
  }

  /** Leave a matchmaking pool and detach its match subscription. */
  leavePool(pool: string): void {
    this.pools.leave(pool);
  }

  /** Send a payload to a single peer. Requires a started client. */
  sendTo(peerId: string, payload: unknown): void {
    this.client.messaging.send(peerId, payload);
  }

  /** Send a payload to every peer in the session. Requires a started client. */
  broadcast(payload: unknown): void {
    this.client.messaging.broadcast(payload);
  }
}
