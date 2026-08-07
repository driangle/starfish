import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import { validateTopic, sendTopicPeers } from "./handler_topic.js";

/** Record the client as a publisher for a topic (§17.2) and immediately deliver
 * the current subscriber map so it can start sending without subscribing. */
export function handleTopicRegister(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
): void {
  const topic = validateTopic(hub, client, frame);
  if (!topic) return;

  const session = hub.getSessionFor(client, frame.header.session!)!;
  session.register(topic, client);

  sendTopicPeers(hub, session, topic);
}

/** Withdraw the client's publisher interest for a topic. */
export function handleTopicUnregister(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
): void {
  const topic = validateTopic(hub, client, frame);
  if (!topic) return;

  const session = hub.getSessionFor(client, frame.header.session!)!;
  session.unregister(topic, client.id);
}

export function handleTopicPublish(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
): void {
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
