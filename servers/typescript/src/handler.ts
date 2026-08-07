import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import { createErrorFrame, ERR_AUTH_REQUIRED, ERR_PROTOCOL_INVALID_FRAME } from "./errors.js";
import { requireSession, handleSessionJoin, handleSessionLeave } from "./handler_session.js";
import { handleTopicSubscribe, handleTopicUnsubscribe } from "./handler_topic.js";
import {
  handleTopicPublish,
  handleTopicRegister,
  handleTopicUnregister,
} from "./handler_topic_publish.js";
import { handleClientSend, handleSessionBroadcast } from "./handler_messaging.js";
import { handlePresenceSet } from "./handler_presence.js";
import { handleStateSet, handleStateGet } from "./handler_state.js";
import { handleStateSubscribe, handleStateUnsubscribe } from "./handler_state_subscription.js";
import { handleClockSync, handleAck, handleNack } from "./handler_system.js";
import { handleClientHello } from "./handler_connection.js";
import {
  handleRTCConnect,
  handleRTCOffer,
  handleRTCAnswer,
  handleRTCIce,
  handleRTCConnected,
  handleRTCDisconnected,
} from "./handler_rtc.js";
import { handlePoolEnter, handlePoolLeave } from "./handler_pool.js";
import { handlePoolClaim, handlePoolAccept, handlePoolReject } from "./handler_pool_match.js";
import { handlePoolAssign } from "./handler_pool_assign.js";

type HandlerFunc = (client: Client, frame: StarfishFrame) => void;

export class Handler {
  private hub: StarfishServer;
  private handlers = new Map<string, HandlerFunc>();

  constructor(hub: StarfishServer) {
    this.hub = hub;

    // Connection
    this.register("client/hello", (c, f) => handleClientHello(this.hub, c, f));
    this.register("heartbeat/ping", (c, f) => this.handlePing(c, f));
    this.register("clock/sync", (c, f) => handleClockSync(this.hub, c, f));

    // Sessions (auth only)
    this.registerAuth("session/join", (c, f) => handleSessionJoin(this.hub, c, f));
    this.registerAuth("session/leave", (c, f) => handleSessionLeave(this.hub, c, f));
    this.registerAuth("ack/ack", (c, f) => handleAck(this.hub, c, f));
    this.registerAuth("ack/nack", (c, f) => handleNack(this.hub, c, f));

    // Pools (auth only)
    this.registerAuth("pool/enter", (c, f) => handlePoolEnter(this.hub, c, f));
    this.registerAuth("pool/leave", (c, f) => handlePoolLeave(this.hub, c, f));
    this.registerAuth("pool/claim", (c, f) => handlePoolClaim(this.hub, c, f));
    this.registerAuth("pool/accept", (c, f) => handlePoolAccept(this.hub, c, f));
    this.registerAuth("pool/reject", (c, f) => handlePoolReject(this.hub, c, f));
    this.registerAuth("pool/assign", (c, f) => handlePoolAssign(this.hub, c, f));

    // Topics (auth + session)
    this.registerSession("topic/subscribe", (c, f) => handleTopicSubscribe(this.hub, c, f));
    this.registerSession("topic/unsubscribe", (c, f) => handleTopicUnsubscribe(this.hub, c, f));
    this.registerSession("topic/publish", (c, f) => handleTopicPublish(this.hub, c, f));
    this.registerSession("topic/register", (c, f) => handleTopicRegister(this.hub, c, f));
    this.registerSession("topic/unregister", (c, f) => handleTopicUnregister(this.hub, c, f));

    // Messaging / presence / state (auth + session)
    this.registerSession("message/send", (c, f) => handleClientSend(this.hub, c, f));
    this.registerSession("session/broadcast", (c, f) => handleSessionBroadcast(this.hub, c, f));
    this.registerSession("presence/set", (c, f) => handlePresenceSet(this.hub, c, f));
    this.registerSession("state/set", (c, f) => handleStateSet(this.hub, c, f));
    this.registerSession("state/get", (c, f) => handleStateGet(this.hub, c, f));
    this.registerSession("state/subscribe", (c, f) => handleStateSubscribe(this.hub, c, f));
    this.registerSession("state/unsubscribe", (c, f) => handleStateUnsubscribe(this.hub, c, f));

    // RTC signaling (auth + session, peer-routed)
    this.registerSession("rtc/connect", (c, f) => handleRTCConnect(this.hub, c, f));
    this.registerSession("rtc/offer", (c, f) => handleRTCOffer(this.hub, c, f));
    this.registerSession("rtc/answer", (c, f) => handleRTCAnswer(this.hub, c, f));
    this.registerSession("rtc/ice", (c, f) => handleRTCIce(this.hub, c, f));
    this.registerSession("rtc/connected", (c, f) => handleRTCConnected(this.hub, c, f));
    this.registerSession("rtc/disconnected", (c, f) => handleRTCDisconnected(this.hub, c, f));
  }

  dispatch(client: Client, frame: StarfishFrame): void {
    const key = `${frame.header.resource}/${frame.header.method}`;
    const handler = this.handlers.get(key);
    if (!handler) {
      client.sendFrame(
        createErrorFrame(
          this.hub.idGen,
          frame.header.id,
          ERR_PROTOCOL_INVALID_FRAME,
          frame.header.resource,
          frame.header.method,
        ),
      );
      return;
    }
    handler(client, frame);
  }

  private requireAuth(fn: HandlerFunc): HandlerFunc {
    return (client: Client, frame: StarfishFrame) => {
      if (!client.authenticated) {
        client.sendFrame(
          createErrorFrame(
            this.hub.idGen,
            frame.header.id,
            ERR_AUTH_REQUIRED,
            frame.header.resource,
            frame.header.method,
          ),
        );
        return;
      }
      fn(client, frame);
    };
  }

  registerAuth(type: string, fn: HandlerFunc): void {
    this.handlers.set(type, this.requireAuth(fn));
  }

  registerSession(type: string, fn: HandlerFunc): void {
    this.handlers.set(type, this.requireAuth(this.requireSession(fn)));
  }

  register(type: string, fn: HandlerFunc): void {
    this.handlers.set(type, fn);
  }

  requireSession(fn: HandlerFunc): HandlerFunc {
    return requireSession(this.hub, fn);
  }

  private handlePing(client: Client, frame: StarfishFrame): void {
    client.sendFrame({
      header: {
        id: this.hub.idGen.messageId(),
        resource: "heartbeat",
        method: "pong",
        kind: "response",
        ts: Date.now(),
        replyTo: frame.header.id,
      },
      payload: { status: "ok" },
    });
  }
}
