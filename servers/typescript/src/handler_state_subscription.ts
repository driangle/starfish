import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import { createErrorFrame, ERR_STATE_INVALID_SUBSCRIPTION } from "./errors.js";

type StateSubscribePayload = {
  scope?: string;
  keys?: string[];
  prefixes?: string[];
};

/** Extracts a string array from an untrusted payload field, defaulting to []. */
function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

export function handleStateSubscribe(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
): void {
  const payload = frame.payload as StateSubscribePayload | undefined;
  const keys = stringArray(payload?.keys);
  const prefixes = stringArray(payload?.prefixes);

  // At least one key or prefix must be present (§12.4).
  if (keys.length === 0 && prefixes.length === 0) {
    client.sendFrame(
      createErrorFrame(
        hub.idGen,
        frame.header.id,
        ERR_STATE_INVALID_SUBSCRIPTION,
        "state",
        "subscribe",
      ),
    );
    return;
  }

  const session = hub.getSessionFor(client, frame.header.session!)!;
  session.subscribeState(client.id, keys, prefixes);

  client.sendFrame(subscriptionResponse(hub, frame, "subscribe"));
}

export function handleStateUnsubscribe(
  hub: StarfishServer,
  client: Client,
  frame: StarfishFrame,
): void {
  const payload = frame.payload as StateSubscribePayload | undefined;

  // Omitting both keys and prefixes clears all subscriptions. Idempotent (§12.4).
  const session = hub.getSessionFor(client, frame.header.session!)!;
  session.unsubscribeState(client.id, stringArray(payload?.keys), stringArray(payload?.prefixes));

  client.sendFrame(subscriptionResponse(hub, frame, "unsubscribe"));
}

function subscriptionResponse(
  hub: StarfishServer,
  frame: StarfishFrame,
  method: "subscribe" | "unsubscribe",
): StarfishFrame {
  return {
    header: {
      id: hub.idGen.messageId(),
      resource: "state",
      method,
      kind: "response",
      session: frame.header.session,
      replyTo: frame.header.id,
    },
    payload: { status: "ok" },
  };
}
