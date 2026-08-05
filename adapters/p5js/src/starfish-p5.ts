import { StarfishClient, type StarfishFrame, type Unsubscribe } from "@driangle/starfish-client";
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

const DEFAULT_THROTTLE_MS = 50;

export class StarfishP5 {
  readonly client: StarfishClient;
  private readonly options: StarfishP5Options;
  private _peers: PeerPresence[] = [];
  private _connected = false;
  private subscriptions: Unsubscribe[] = [];
  private pendingSubscriptions: Array<{
    topic: string;
    cb: (payload: unknown, from: string) => void;
  }> = [];
  private readonly presence: PresenceThrottle;
  private readonly shared: SharedState;
  private readonly pools: PoolManager;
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

    this.subscriptions.push(
      this.client.connection$.subscribe((state) => {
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

  /** Connect and land in a session — by named `session` or Project `policy`. */
  async start(): Promise<void> {
    await connectAndJoin(this.client, this.options);
    this.shared.start();

    for (const { topic, cb } of this.pendingSubscriptions) {
      await this.subscribeInternal(topic, cb);
    }
    this.pendingSubscriptions = [];

    this._media?.start();
  }

  async stop(): Promise<void> {
    this._media?.stop();
    this.presence.stop();
    this.shared.stop();
    this.pools.stop();
    for (const unsub of this.subscriptions) {
      unsub();
    }
    this.subscriptions = [];
    await this.client.disconnect();
  }

  /** The realtime media plane. Throws unless `media` was enabled in the options. */
  get media(): StarfishMedia {
    if (!this._media) throw new Error("Media not enabled — pass `media: true` to starfishP5().");
    return this._media;
  }

  get connected(): boolean {
    return this._connected;
  }

  get clientId(): string | null {
    return this.client.clientId;
  }

  get peers(): PeerPresence[] {
    return this._peers;
  }

  eachPeer(fn: (peer: PeerPresence) => void): void {
    for (const peer of this._peers) {
      fn(peer);
    }
  }

  setPresence(data: Record<string, unknown>): void {
    this.presence.set(data);
  }

  /**
   * Subscribe to a topic. The payload type defaults to `unknown` (narrow it in
   * the callback); pass a type argument — `on<Point>("cursor", p => …)` — when
   * you know the wire shape and want it checked at the call site.
   */
  on<T = unknown>(topic: string, cb: (payload: T, from: string) => void): void {
    const handler = cb as (payload: unknown, from: string) => void;
    if (!this._connected) {
      this.pendingSubscriptions.push({ topic, cb: handler });
      return;
    }
    this.subscribeInternal(topic, handler);
  }

  private async subscribeInternal(
    topic: string,
    cb: (payload: unknown, from: string) => void,
  ): Promise<void> {
    await this.client.topics.subscribe(topic);
    const unsub = this.client.topics.topic$(topic).subscribe((frame: StarfishFrame) => {
      cb(frame.payload, frame.header.from ?? "");
    });
    this.subscriptions.push(unsub);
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

  onShared(key: string, cb: (data: unknown) => void): void {
    this.shared.watch(key, cb);
  }

  /** Legacy ad-hoc pool entry (implicit / non-lockdown Projects). See {@link PoolOptions}. */
  async joinPool(pool: string, options: PoolOptions, onMatch: PoolMatchCallback): Promise<void> {
    await this.pools.join(pool, options, onMatch);
  }

  /**
   * Policy-based pool entry: match through a declared policy and receive the
   * match via `onMatch`. Unlike a policy-based `start()`, this does not auto-join
   * the matched session. Leave with `leavePool(policy)`. See {@link PolicyPoolOptions}.
   */
  async joinPolicy(
    policy: string,
    options: PolicyPoolOptions,
    onMatch: PoolMatchCallback,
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
