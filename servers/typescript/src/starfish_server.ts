import http from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import type { StarfishConfig } from "./config.js";
import { IDGenerator } from "./id.js";
import { Handler } from "./handler.js";
import { Client } from "./client.js";
import { Session } from "./session.js";
import { Pool, type PoolMode } from "./pool.js";
import { ResumeRegistry } from "./resume.js";
import { HeartbeatChecker } from "./heartbeat.js";
import { DEFAULT_INSTANCE, DEFAULT_NAMESPACE, poolKey, sessionKey } from "./keys.js";

export class StarfishServer {
  readonly config: StarfishConfig;
  readonly idGen: IDGenerator;
  readonly handler: Handler;
  readonly resumes: ResumeRegistry;

  private clients = new Map<string, Client>();
  private sessions = new Map<string, Session>();
  private pools = new Map<string, Pool>();
  private wss: WebSocketServer;
  private server: http.Server;
  private heartbeat: HeartbeatChecker;

  constructor(config: StarfishConfig) {
    this.config = config;
    this.idGen = new IDGenerator();
    this.resumes = new ResumeRegistry(this);
    this.heartbeat = new HeartbeatChecker(this);
    this.handler = new Handler(this);

    this.server = http.createServer((_req, res) => {
      res.writeHead(404);
      res.end();
    });

    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: config.maxWsMessageSize,
    });

    this.server.on("upgrade", (req, socket, head) => {
      const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
      if (url.pathname !== "/starfish") {
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.handleConnection(ws);
      });
    });
  }

  start(): Promise<void> {
    return new Promise((resolve) => {
      this.server.listen(this.config.port, () => {
        console.log(`Starfish server listening on :${this.config.port}`);
        this.heartbeat.start();
        resolve();
      });
    });
  }

  registerClient(client: Client): void {
    this.clients.set(client.id, client);
  }

  removeClient(client: Client): void {
    if (client.id && this.clients.has(client.id)) {
      this.clients.delete(client.id);
    }
  }

  getClient(clientId: string): Client | undefined {
    return this.clients.get(clientId);
  }

  getClients(): Iterable<Client> {
    return this.clients.values();
  }

  getSession(
    name: string,
    namespace: string = DEFAULT_NAMESPACE,
    instance: string = DEFAULT_INSTANCE,
  ): Session | undefined {
    return this.sessions.get(sessionKey(name, namespace, instance));
  }

  /** Resolve the session a client is joined to by name, using the connection's
   * namespace and the instance recorded at join (§6.1). */
  getSessionFor(client: Client, name: string): Session | undefined {
    const instance = client.sessions.get(name);
    if (instance === undefined) return undefined;
    return this.getSession(name, client.namespace, instance);
  }

  getOrCreateSession(
    name: string,
    namespace: string = DEFAULT_NAMESPACE,
    instance: string = DEFAULT_INSTANCE,
  ): Session {
    const key = sessionKey(name, namespace, instance);
    let session = this.sessions.get(key);
    if (session) return session;

    session = new Session({ namespace, name, instance }, this);
    this.sessions.set(key, session);
    return session;
  }

  removeSession(
    name: string,
    namespace: string = DEFAULT_NAMESPACE,
    instance: string = DEFAULT_INSTANCE,
  ): void {
    const key = sessionKey(name, namespace, instance);
    const session = this.sessions.get(key);
    if (session) {
      session.destroy();
      this.sessions.delete(key);
    }
  }

  getPool(name: string, namespace: string = DEFAULT_NAMESPACE): Pool | undefined {
    return this.pools.get(poolKey(name, namespace));
  }

  getOrCreatePool(
    name: string,
    mode: PoolMode,
    groupSize: number,
    namespace: string = DEFAULT_NAMESPACE,
  ): Pool {
    const key = poolKey(name, namespace);
    let pool = this.pools.get(key);
    if (pool) return pool;

    pool = new Pool(name, mode, groupSize);
    this.pools.set(key, pool);
    return pool;
  }

  removePool(name: string, namespace: string = DEFAULT_NAMESPACE): void {
    this.pools.delete(poolKey(name, namespace));
  }

  handleClientDisconnect(client: Client): void {
    this.resumes.store(client);
  }

  shutdown(): Promise<void> {
    this.heartbeat.stop();
    return new Promise((resolve) => {
      for (const client of this.clients.values()) {
        client.close();
      }
      this.clients.clear();
      this.wss.close(() => {
        this.server.close(() => resolve());
      });
    });
  }

  private handleConnection(ws: WebSocket): void {
    const client = new Client(this, ws);
    client.start();
  }
}
