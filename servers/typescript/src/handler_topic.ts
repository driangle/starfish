import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { Session } from "./session.js";
import type { StarfishServer } from "./starfish_server.js";
import {
  createErrorFrame,
  ERR_TOPIC_INVALID,
  ERR_TOPIC_NOT_SUBSCRIBED,
} from "./errors.js";
import { MAX_TOPIC_NAME_LENGTH } from "./limits.js";

function validateTopic(hub: StarfishServer, client: Client, frame: StarfishFrame): string | null {
  if (!frame.header.topic || frame.header.topic.length > MAX_TOPIC_NAME_LENGTH) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_TOPIC_INVALID, "topic", frame.header.method),
    );
    return null;
  }
  return frame.header.topic;
}

export function handleTopicSubscribe(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  const topic = validateTopic(hub, client, frame);
  if (!topic) return;

  const session = hub.getSessionFor(client, frame.header.session!)!;
  session.subscribe(topic, client);

  let sessionTopics = client.topics.get(frame.header.session!);
  if (!sessionTopics) {
    sessionTopics = new Set();
    client.topics.set(frame.header.session!, sessionTopics);
  }
  sessionTopics.add(topic);

  client.sendFrame({
    header: {
      id: hub.idGen.messageId(),
      resource: "topic",
      method: "subscribe",
      kind: "response",
      session: frame.header.session,
      topic,
      replyTo: frame.header.id,
    },
    payload: { status: "ok" },
  });

  // If the topic has a retained value, deliver it immediately after the
  // subscribe response as a topic/message with header.retained: true, preserving
  // the original publisher's `from` (§8.4). Always over WebSocket.
  const retained = session.getRetained(topic);
  if (retained) {
    client.sendFrame({
      header: {
        id: hub.idGen.messageId(),
        resource: "topic",
        method: "message",
        kind: "event",
        session: frame.header.session,
        topic,
        from: retained.from,
        retained: true,
      },
      payload: retained.payload,
    });
  }

  sendTopicPeers(hub, session, topic);
}

export function handleTopicUnsubscribe(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  const topic = validateTopic(hub, client, frame);
  if (!topic) return;

  const session = hub.getSessionFor(client, frame.header.session!)!;

  // Unsubscribing from a topic the client never subscribed to is an error.
  const sessionTopics = client.topics.get(frame.header.session!);
  if (!sessionTopics || !sessionTopics.has(topic)) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_TOPIC_NOT_SUBSCRIBED, "topic", "unsubscribe"),
    );
    return;
  }

  session.unsubscribe(topic, client.id);

  sessionTopics.delete(topic);
  if (sessionTopics.size === 0) {
    client.topics.delete(frame.header.session!);
  }

  client.sendFrame({
    header: {
      id: hub.idGen.messageId(),
      resource: "topic",
      method: "unsubscribe",
      kind: "response",
      session: frame.header.session,
      topic,
      replyTo: frame.header.id,
    },
    payload: { status: "ok" },
  });

  sendTopicPeers(hub, session, topic);
}

/** Record the client as a publisher for a topic (§17.2) and immediately deliver
 * the current subscriber map so it can start sending without subscribing. */
export function handleTopicRegister(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  const topic = validateTopic(hub, client, frame);
  if (!topic) return;

  const session = hub.getSessionFor(client, frame.header.session!)!;
  session.register(topic, client);

  sendTopicPeers(hub, session, topic);
}

/** Withdraw the client's publisher interest for a topic. */
export function handleTopicUnregister(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  const topic = validateTopic(hub, client, frame);
  if (!topic) return;

  const session = hub.getSessionFor(client, frame.header.session!)!;
  session.unregister(topic, client.id);
}

export function handleTopicPublish(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  const topic = validateTopic(hub, client, frame);
  if (!topic) return;

  const session = hub.getSessionFor(client, frame.header.session!)!;

  // Retention (§8.4) is orthogonal to live delivery: cache (or clear, on a null
  // payload) before fanning out, then deliver to current subscribers as usual.
  if (frame.header.retain === true) {
    if (frame.payload == null) {
      session.clearRetained(topic);
    } else {
      session.setRetained(topic, frame.payload, client.id);
    }
  }

  const subscribers = session.getSubscribers(topic);
  for (const sub of subscribers) {
    sub.sendFrame({
      header: {
        id: frame.header.id,
        resource: "topic",
        method: "message",
        kind: "event",
        session: frame.header.session,
        topic,
        from: client.id,
        ...(frame.header.execAt !== undefined ? { execAt: frame.header.execAt } : {}),
      },
      payload: frame.payload,
    });
  }
}

function sendTopicPeers(hub: StarfishServer, session: Session, topic: string): void {
  const subscriberIds = session.getTopicSubscriberIds(topic);

  const frame: StarfishFrame = {
    header: {
      id: hub.idGen.messageId(),
      resource: "topic",
      method: "peers",
      kind: "event",
      topic,
    },
    payload: { subscribers: subscriberIds },
  };

  // Deliver to the topic's recipients: subscribers ∪ registered publishers
  // (§17.2). The payload lists subscribers only; publishers receive it so they
  // know who to send to.
  for (const recipient of session.getTopicRecipients(topic)) {
    recipient.sendFrame(frame);
  }
}
