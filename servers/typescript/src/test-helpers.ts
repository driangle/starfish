import { Handler } from "./handler.js";
import { IDGenerator } from "./id.js";
import { defaultConfig } from "./config.js";
import { Session } from "./session.js";
import { Pool, type PoolMode } from "./pool.js";
import { ResumeRegistry } from "./resume.js";
import { DEFAULT_INSTANCE, DEFAULT_NAMESPACE, poolKey, sessionKey } from "./keys.js";
import type { StarfishFrame } from "./types.js";
import type { Client, ClientInfo } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";

export function createTestHub(): StarfishServer {
  const config = defaultConfig();
  const idGen = new IDGenerator();
  const clients = new Map<string, Client>();
  const sessions = new Map<string, Session>();
  const pools = new Map<string, Pool>();

  const hub: Record<string, unknown> = {
    config,
    idGen,
    handler: null,
    resumes: null,
    registerClient(c: Client) {
      clients.set(c.id, c);
    },
    removeClient(c: Client) {
      clients.delete(c.id);
    },
    getClient(id: string) {
      return clients.get(id);
    },
    getClients() {
      return clients.values();
    },
    getSession(name: string, namespace = DEFAULT_NAMESPACE, instance = DEFAULT_INSTANCE) {
      return sessions.get(sessionKey(name, namespace, instance));
    },
    getSessionFor(client: Client, name: string) {
      const instance = client.sessions.get(name);
      if (instance === undefined) return undefined;
      return sessions.get(sessionKey(name, client.namespace, instance));
    },
    getOrCreateSession(name: string, namespace = DEFAULT_NAMESPACE, instance = DEFAULT_INSTANCE) {
      const key = sessionKey(name, namespace, instance);
      let s = sessions.get(key);
      if (s) return s;
      s = new Session({ namespace, name, instance }, hub as unknown as StarfishServer);
      sessions.set(key, s);
      return s;
    },
    removeSession(name: string, namespace = DEFAULT_NAMESPACE, instance = DEFAULT_INSTANCE) {
      const key = sessionKey(name, namespace, instance);
      const s = sessions.get(key);
      if (s) {
        s.destroy();
        sessions.delete(key);
      }
    },
    getPool(name: string, namespace = DEFAULT_NAMESPACE) {
      return pools.get(poolKey(name, namespace));
    },
    getOrCreatePool(name: string, mode: PoolMode, groupSize: number, namespace = DEFAULT_NAMESPACE) {
      const key = poolKey(name, namespace);
      let p = pools.get(key);
      if (p) return p;
      p = new Pool(name, mode, groupSize);
      pools.set(key, p);
      return p;
    },
    removePool(name: string, namespace = DEFAULT_NAMESPACE) {
      pools.delete(poolKey(name, namespace));
    },
    handleClientDisconnect(client: Client) {
      (hub.resumes as ResumeRegistry).store(client);
    },
  };

  hub.resumes = new ResumeRegistry(hub as unknown as StarfishServer);
  hub.handler = new Handler(hub as unknown as StarfishServer);
  return hub as unknown as StarfishServer;
}

type TestClient = {
  id: string;
  name: string;
  role: string;
  meta: unknown;
  namespace: string;
  rtcCapable: boolean;
  authenticated: boolean;
  lastActivity: number;
  sessions: Map<string, string>;
  pools: Set<string>;
  topics: Map<string, Set<string>>;
  sent: StarfishFrame[];
  sendFrame(frame: StarfishFrame): void;
  info(): ClientInfo;
  close(): void;
};

export function createTestClient(
  _hub: StarfishServer,
): Client & { sent: StarfishFrame[] } {
  const sent: StarfishFrame[] = [];
  const client: TestClient = {
    id: "",
    name: "",
    role: "",
    meta: undefined,
    namespace: DEFAULT_NAMESPACE,
    rtcCapable: false,
    authenticated: false,
    lastActivity: Date.now(),
    sessions: new Map<string, string>(),
    pools: new Set<string>(),
    topics: new Map<string, Set<string>>(),
    sent,
    sendFrame(frame: StarfishFrame) {
      if (this.id && !frame.header.from) frame.header.from = this.id;
      sent.push(structuredClone(frame));
    },
    info(): ClientInfo {
      const ci: ClientInfo = { id: this.id };
      if (this.name) ci.name = this.name;
      if (this.role) ci.role = this.role;
      if (this.meta !== undefined) ci.meta = this.meta;
      return ci;
    },
    close() {},
  };
  return client as unknown as Client & { sent: StarfishFrame[] };
}

export function authenticate(
  hub: StarfishServer,
  client: Client & { sent: StarfishFrame[] },
): void {
  hub.handler.dispatch(client, {
    header: {
      id: "hello",
      resource: "client",
      method: "hello",
      kind: "request",
    },
    payload: { versions: [1] },
  });
  client.sent.length = 0;
}
