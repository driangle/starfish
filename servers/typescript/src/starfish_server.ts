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
import { DEFAULT_INSTANCE, DEFAULT_PROJECT, poolKey, sessionKey } from "./keys.js";
import type { ProjectStore } from "./project_store.js";
import { handleAdminRequest } from "./admin_api.js";

export class StarfishServer {
  readonly config: StarfishConfig;
  readonly idGen: IDGenerator;
  readonly handler: Handler;
  readonly resumes: ResumeRegistry;
  readonly store: ProjectStore;

  private clients = new Map<string, Client>();
  private sessions = new Map<string, Session>();
  private pools = new Map<string, Pool>();
  private wss: WebSocketServer;
  private server: http.Server;
  private heartbeat: HeartbeatChecker;

  constructor(config: StarfishConfig) {
    this.config = config;
    this.idGen = new IDGenerator();
    this.store = config.projectStore;
    this.resumes = new ResumeRegistry(this);
    this.heartbeat = new HeartbeatChecker(this);
    this.handler = new Handler(this);

    this.server = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
      // Control plane (§26): the `/admin` REST API is mounted only when a
      // management key is configured; otherwise it stays a plain 404.
      if (config.managementKey && url.pathname.startsWith("/admin")) {
        handleAdminRequest(req, res, url, this.store, config.managementKey);
        return;
      }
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
        console.log(`Starfish server listening on :${this.address()?.port ?? this.config.port}`);
        this.heartbeat.start();
        resolve();
      });
    });
  }

  /** The bound TCP address once `start()` has resolved, or `null` before then.
   * Useful when listening on an ephemeral port (`port: 0`). */
  address(): { port: number } | null {
    const addr = this.server.address();
    return addr && typeof addr === "object" ? { port: addr.port } : null;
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
    project: string = DEFAULT_PROJECT,
    instance: string = DEFAULT_INSTANCE,
  ): Session | undefined {
    return this.sessions.get(sessionKey(name, project, instance));
  }

  /** Resolve the session a client is joined to by name, using the connection's
   * Project and the instance recorded at join (§6.1). */
  getSessionFor(client: Client, name: string): Session | undefined {
    const instance = client.sessions.get(name);
    if (instance === undefined) return undefined;
    return this.getSession(name, client.project, instance);
  }

  getOrCreateSession(
    name: string,
    project: string = DEFAULT_PROJECT,
    instance: string = DEFAULT_INSTANCE,
  ): Session {
    const key = sessionKey(name, project, instance);
    let session = this.sessions.get(key);
    if (session) return session;

    session = new Session({ project, name, instance }, this);
    this.sessions.set(key, session);
    return session;
  }

  removeSession(
    name: string,
    project: string = DEFAULT_PROJECT,
    instance: string = DEFAULT_INSTANCE,
  ): void {
    const key = sessionKey(name, project, instance);
    const session = this.sessions.get(key);
    if (session) {
      session.destroy();
      this.sessions.delete(key);
    }
  }

  getPool(name: string, project: string = DEFAULT_PROJECT): Pool | undefined {
    return this.pools.get(poolKey(name, project));
  }

  getOrCreatePool(
    name: string,
    mode: PoolMode,
    groupSize: number,
    project: string = DEFAULT_PROJECT,
  ): Pool {
    const key = poolKey(name, project);
    let pool = this.pools.get(key);
    if (pool) return pool;

    pool = new Pool(name, mode, groupSize);
    this.pools.set(key, pool);
    return pool;
  }

  removePool(name: string, project: string = DEFAULT_PROJECT): void {
    this.pools.delete(poolKey(name, project));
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
