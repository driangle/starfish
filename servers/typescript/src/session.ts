import type { Client, ClientInfo } from "./client.js";
import type { StarfishFrame } from "./types.js";
import type { StarfishServer } from "./starfish_server.js";
import { PresenceThrottle } from "./presence.js";
import { StateStore } from "./state_store.js";
import { StateSubscriptions } from "./state_subscriptions.js";

export type SessionIdentity = {
  project: string;
  name: string;
  instance: string;
};

/** A cached last-value topic message (§8.4): the payload plus the publisher. */
export type RetainedMessage = {
  payload: Record<string, unknown> | undefined;
  from: string;
};

export class Session {
  readonly project: string;
  readonly name: string;
  readonly instance: string;
  readonly state = new StateStore();
  private clients = new Map<string, Client>();
  private topics = new Map<string, Map<string, Client>>();
  private publishers = new Map<string, Map<string, Client>>();
  private presence: PresenceThrottle;
  private presenceData = new Map<string, unknown>();
  private stateSubs = new StateSubscriptions(); // per-connection state subs (§12.4)
  // Retained (last-value) topic messages (§8.4), keyed by topic. Each holds the
  // last payload published with header.retain and the original publisher's id.
  private retained = new Map<string, RetainedMessage>();

  constructor(identity: SessionIdentity, hub: StarfishServer) {
    this.project = identity.project;
    this.name = identity.name;
    this.instance = identity.instance;
    this.presence = new PresenceThrottle(this, hub);
  }

  addClient(client: Client): ClientInfo[] {
    this.clients.set(client.id, client);

    const infos: ClientInfo[] = [];
    for (const c of this.clients.values()) {
      infos.push(c.info());
    }
    return infos;
  }

  removeClient(clientId: string): boolean {
    this.clients.delete(clientId);
    this.presenceData.delete(clientId);
    this.stateSubs.clear(clientId);

    for (const [topic, subs] of this.topics) {
      subs.delete(clientId);
      if (subs.size === 0) {
        this.topics.delete(topic);
      }
    }

    for (const [topic, pubs] of this.publishers) {
      pubs.delete(clientId);
      if (pubs.size === 0) {
        this.publishers.delete(topic);
      }
    }

    return this.clients.size === 0;
  }

  getClient(clientId: string): Client | undefined {
    return this.clients.get(clientId);
  }

  hasClient(clientId: string): boolean {
    return this.clients.has(clientId);
  }

  broadcast(frame: StarfishFrame, excludeId?: string): void {
    for (const [id, client] of this.clients) {
      if (id !== excludeId) {
        client.sendFrame(frame);
      }
    }
  }

  // Per-key state subscription management (§12.4) delegates to StateSubscriptions.
  subscribeState(clientId: string, keys: string[], prefixes: string[]): void {
    this.stateSubs.add(clientId, keys, prefixes);
  }

  unsubscribeState(clientId: string, keys: string[], prefixes: string[]): void {
    this.stateSubs.remove(clientId, keys, prefixes);
  }

  /** Fan out a `session`-scoped state/changed event honoring each client's subscription (§12.4/§12.5). */
  broadcastStateChanged(frame: StarfishFrame, key: string, excludeId?: string): void {
    for (const [id, client] of this.clients) {
      if (id === excludeId) continue;
      if (!this.stateSubs.delivers(id, key)) continue;
      client.sendFrame(frame);
    }
  }

  subscribe(topic: string, client: Client): void {
    let subs = this.topics.get(topic);
    if (!subs) {
      subs = new Map();
      this.topics.set(topic, subs);
    }
    subs.set(client.id, client);
  }

  unsubscribe(topic: string, clientId: string): void {
    const subs = this.topics.get(topic);
    if (!subs) return;
    subs.delete(clientId);
    if (subs.size === 0) {
      this.topics.delete(topic);
    }
  }

  isSubscribed(topic: string, clientId: string): boolean {
    return this.topics.get(topic)?.has(clientId) ?? false;
  }

  getSubscribers(topic: string): Client[] {
    const subs = this.topics.get(topic);
    if (!subs) return [];
    return [...subs.values()];
  }

  getTopicSubscriberIds(topic: string): string[] {
    const subs = this.topics.get(topic);
    if (!subs) return [];
    return [...subs.keys()];
  }

  /** Record a client as a publisher for a topic (§17.2). Publishers receive the
   * topic/peers map but are not added to the subscriber list. */
  register(topic: string, client: Client): void {
    let pubs = this.publishers.get(topic);
    if (!pubs) {
      pubs = new Map();
      this.publishers.set(topic, pubs);
    }
    pubs.set(client.id, client);
  }

  /** Remove a client from a topic's publisher set. */
  unregister(topic: string, clientId: string): void {
    const pubs = this.publishers.get(topic);
    if (!pubs) return;
    pubs.delete(clientId);
    if (pubs.size === 0) {
      this.publishers.delete(topic);
    }
  }

  /** The clients that should receive the topic/peers event for a topic: the
   * union of subscribers and registered publishers (§17.2). */
  getTopicRecipients(topic: string): Client[] {
    const recipients = new Map<string, Client>();
    for (const [id, c] of this.topics.get(topic) ?? []) recipients.set(id, c);
    for (const [id, c] of this.publishers.get(topic) ?? []) recipients.set(id, c);
    return [...recipients.values()];
  }

  setPresence(clientId: string, payload: unknown): void {
    this.presenceData.set(clientId, payload);
    this.presence.set(clientId, payload);
  }

  getPresence(clientId: string): unknown {
    return this.presenceData.get(clientId);
  }

  /** Cache a topic's last value for replay to future subscribers (§8.4). */
  setRetained(topic: string, payload: Record<string, unknown> | undefined, from: string): void {
    this.retained.set(topic, { payload, from });
  }

  /** Delete a topic's retained value (a retain publish with a null payload, §8.4). */
  clearRetained(topic: string): void {
    this.retained.delete(topic);
  }

  getRetained(topic: string): RetainedMessage | undefined {
    return this.retained.get(topic);
  }

  destroy(): void {
    this.presence.stop();
    // Retained values live with the session and are destroyed with it (§8.4).
    this.retained.clear();
  }
}
