import {
  StarfishError,
  type StarfishFrame,
  type StarfishClientOptions,
  type WebSocketLike,
  type ConnectionState,
} from "./types.js";
import { Observable, EventStream } from "./emitter.js";
import { PendingRequests } from "./pending.js";
import { validateSerializable } from "./validate.js";
import { MAX_WS_MESSAGE_SIZE, validatePayloadSize, validateMetaSize } from "./limits.js";
import { computeReconnectDelay } from "./reconnect.js";
import { establishConnection } from "./establish.js";
import { parseInboundFrame } from "./inbound-frame.js";
import { buildHelloFrame, parseWelcome } from "./hello-payload.js";

const DEFAULT_REQUEST_TIMEOUT = 10_000;
/** How long a socket has to open and complete the handshake before we give up. */
const CONNECT_TIMEOUT = 10_000;

export class Connection {
  private options: StarfishClientOptions;
  private ws: WebSocketLike | null = null;
  private pending = new PendingRequests();
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionalClose = false;
  clientId: string | null = null;
  resumeToken: string | null = null;
  /** Effective Project from the welcome (§3.5); `requestedProject` is the one declared at handshake. */
  project: string | null = null;
  private requestedProject: string | undefined;
  heartbeatInterval = 15_000;
  serverTime: number | null = null;
  readonly state$ = new Observable<ConnectionState>("disconnected");
  readonly frames$ = new EventStream<StarfishFrame>();

  constructor(options: StarfishClientOptions) {
    // Fail fast at construction: an oversized client.meta can never be sent.
    validateMetaSize(options.client?.meta, "Client meta");
    this.options = options;
    this.requestedProject = options.project;
  }

  /** Declare the Project to bind at the next handshake (fixed once connected, §3.5.1). */
  setProject(project: string): void {
    this.requestedProject = project;
  }

  async connect(): Promise<StarfishFrame> {
    // Guard against opening a second socket while one is connecting or live.
    // Without this, a manual connect() racing an auto-reconnect would orphan a
    // socket whose handlers keep mutating shared state.
    if (this.ws) {
      throw new StarfishError(
        "ALREADY_CONNECTED",
        "A connection is already established or in progress; call disconnect() first",
      );
    }
    // A manual connect supersedes any pending auto-reconnect timer.
    this.cancelReconnect();
    this.intentionalClose = false;
    this.state$.set("connecting");

    let ws: WebSocketLike;
    try {
      ws = this.ws = this.createWebSocket();
    } catch (err) {
      this.ws = null;
      this.state$.set("disconnected");
      throw err;
    }

    try {
      return await establishConnection({
        ws,
        timeoutMs: CONNECT_TIMEOUT,
        handshake: () => this.doHandshake(),
        onMessage: (ev) => this.handleMessage(ev),
        onClose: () => this.handleClose(),
      });
    } catch (err) {
      // Only clear state if this socket is still the active one — a racing
      // reconnect may already have installed a newer socket and its own state.
      if (this.ws === ws) {
        this.ws = null;
        this.state$.set("disconnected");
      }
      throw err;
    }
  }

  private handleMessage(ev: any): void {
    const frame = parseInboundFrame(ev);
    if (!frame) return;
    if (!this.pending.resolve(frame)) {
      this.frames$.emit(frame);
    }
  }

  async disconnect(): Promise<void> {
    this.intentionalClose = true;
    this.cancelReconnect();
    this.pending.rejectAll(new StarfishError("DISCONNECTED", "Client disconnected"));
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.close(1000, "client disconnect");
      this.ws = null;
    }

    this.state$.set("disconnected");
  }

  send(frame: StarfishFrame): void {
    if (!this.ws || this.ws.readyState !== 1) {
      throw new StarfishError("NOT_CONNECTED", "Not connected");
    }
    validateSerializable(frame, "Frame");
    const json = JSON.stringify(frame);
    validatePayloadSize(json, MAX_WS_MESSAGE_SIZE, "WebSocket message");
    this.ws.send(json);
  }

  sendAndWait(frame: StarfishFrame, timeout = DEFAULT_REQUEST_TIMEOUT): Promise<StarfishFrame> {
    const promise = this.pending.add(frame.header.id, timeout);
    this.send(frame);
    return promise;
  }

  private createWebSocket(): WebSocketLike {
    if (this.options.ws) {
      return this.options.ws(this.options.server);
    }
    const WS = typeof globalThis !== "undefined" ? (globalThis as any).WebSocket : undefined;
    if (!WS) {
      throw new StarfishError(
        "NO_WEBSOCKET",
        "No WebSocket implementation available. Provide one via options.ws.",
      );
    }
    return new WS(this.options.server) as WebSocketLike;
  }

  private async doHandshake(): Promise<StarfishFrame> {
    const welcome = await this.sendAndWait(
      buildHelloFrame({
        options: this.options,
        resumeToken: this.resumeToken,
        project: this.requestedProject,
      }),
    );
    const info = parseWelcome(welcome, {
      project: this.project,
      heartbeatInterval: this.heartbeatInterval,
    });
    this.clientId = info.clientId;
    this.resumeToken = info.resumeToken;
    this.project = info.project;
    this.heartbeatInterval = info.heartbeatInterval;
    this.serverTime = info.serverTime;
    this.reconnectAttempt = 0;
    this.state$.set("connected");
    return welcome;
  }

  private handleClose(): void {
    this.ws = null;
    if (this.intentionalClose) {
      this.state$.set("disconnected");
      return;
    }
    this.pending.rejectAll(new StarfishError("CONNECTION_LOST", "Connection lost"));
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    const delay = computeReconnectDelay(this.reconnectAttempt, this.options.reconnect);
    if (delay === null) {
      this.state$.set("disconnected");
      return;
    }

    this.state$.set("reconnecting");
    this.reconnectAttempt++;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect().catch(() => {});
    }, delay);
  }

  private cancelReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
