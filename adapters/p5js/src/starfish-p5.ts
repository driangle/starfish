import { StarfishClient, type Unsubscribe } from "@driangle/starfish-client";
import type {
  StarfishP5Options,
  PeerPresence,
  PoolOptions,
  PolicyPoolOptions,
  PoolMatchCallback,
} from "./types.js";
import { connectAndJoin } from "./connect.js";
import { toPeers } from "./peers.js";
import { hookRemove } from "./p5-lifecycle.js";
import { StarfishMedia } from "./media.js";
import { resolveRtcOptions } from "./rtc-options.js";
import { PresenceThrottle } from "./presence-throttle.js";
import { SharedState } from "./shared-state.js";
import { PoolManager } from "./pool-manager.js";
import { TopicRouter } from "./topic-router.js";

const DEFAULT_THROTTLE_MS = 50;

/**
 * Starfish adapter for p5.js sketches. Only {@link on}/{@link onShared} may run
 * before {@link start} (they buffer and attach on connect); every other verb
 * needs a started client, so call it after `await sf.start()`.
 */
export class StarfishP5 {
  readonly client: StarfishClient;
  private readonly options: StarfishP5Options;
  private _peers: PeerPresence[] = [];
  private _connected = false;
  private started = false;
  private subscriptions: Unsubscribe[] = [];
  private readonly presence: PresenceThrottle;
  private readonly shared: SharedState;
  private readonly pools: PoolManager;
  private readonly topics: TopicRouter;
  private readonly _media: StarfishMedia | null;

  constructor(options: StarfishP5Options) {
    this.options = options;
    const throttleMs = options.presence?.throttleMs ?? DEFAULT_THROTTLE_MS;

    const rtc = resolveRtcOptions(options.media);
    this.client = new StarfishClient({
      server: options.url,
      project: options.project,
      client: { name: options.name, meta: options.meta },
      auth: options.auth,
      reconnect: options.reconnect,
      rtc,
    });

    this._media =
      options.media && rtc
        ? new StarfishMedia({ client: this.client, media: options.media, p5: options.p5 })
        : null;

    this.presence = new PresenceThrottle(throttleMs, (data) => this.client.presence.set(data));
    this.shared = new SharedState(
      () => this.client,
      () => this._connected,
    );
    this.pools = new PoolManager(() => this.client);
    this.topics = new TopicRouter(() => this.client);

    this.subscriptions.push(
      this.client.connectionState$.subscribe((state) => {
        this._connected = state === "connected";
      }),
    );

    this.subscriptions.push(
      this.client.presence$.subscribe((presenceMap) => {
        this._peers = toPeers(presenceMap, this.client.clientId);
      }),
    );

    hookRemove(options.p5, () => this.stop());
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
    this._peers = [];
    for (const unsub of this.subscriptions) {
      unsub();
    }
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

  get connected(): boolean {
    return this._connected;
  }

  get clientId(): string | null {
    return this.client.clientId;
  }

  /** A snapshot of the other peers in the session (mutating it won't affect adapter state). */
  get peers(): PeerPresence[] {
    return [...this._peers];
  }

  eachPeer(fn: (peer: PeerPresence) => void): void {
    for (const peer of this._peers) fn(peer);
  }

  setPresence(data: Record<string, unknown>): void {
    this.presence.set(data);
  }

  /**
   * Subscribe to a topic (buffered until {@link start}). Returns an unsubscribe
   * that detaches just this callback; the same topic is subscribed once at the
   * SDK level, so it never double-delivers. Type the payload: `on<Point>(…)`.
   */
  on<T = unknown>(topic: string, cb: (payload: T, from: string) => void): Unsubscribe {
    return this.topics.on(topic, cb as (payload: unknown, from: string) => void);
  }

  emit(topic: string, payload: unknown): void {
    this.client.topics.publish(topic, payload);
  }

  async setShared(key: string, value: unknown): Promise<void> {
    await this.client.state.set({ key, scope: "session", op: "replace", value });
  }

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

  /** Legacy ad-hoc pool entry (implicit / non-lockdown Projects). See {@link PoolOptions}. */
  async joinPool(
    pool: string,
    onMatch: PoolMatchCallback,
    options: PoolOptions = {},
  ): Promise<void> {
    await this.pools.join(pool, options, onMatch);
  }

  /**
   * Policy-based pool entry: match through a declared policy and receive the
   * match via `onMatch`. Unlike a policy-based `start()`, this does not auto-join
   * the matched session. Leave with `leavePool(policy)`. See {@link PolicyPoolOptions}.
   */
  async joinPolicy(
    policy: string,
    onMatch: PoolMatchCallback,
    options: PolicyPoolOptions = {},
  ): Promise<void> {
    await this.pools.joinByPolicy(policy, options, onMatch);
  }

  async leavePool(pool: string): Promise<void> {
    this.pools.leave(pool);
  }

  sendTo(peerId: string, payload: unknown): void {
    this.client.messaging.send(peerId, payload);
  }

  broadcast(payload: unknown): void {
    this.client.messaging.broadcast(payload);
  }
}
