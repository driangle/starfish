import type { StarfishFrame } from "./types.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";
import { createErrorFrame, ERR_DATA_INVALID_SUBSCRIPTION } from "./errors.js";

type DataSubscribePayload = {
  scope?: string;
  keys?: string[];
  prefixes?: string[];
};

/** Extracts a string array from an untrusted payload field, defaulting to []. */
function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

export function handleDataSubscribe(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  const payload = frame.payload as DataSubscribePayload | undefined;
  const keys = stringArray(payload?.keys);
  const prefixes = stringArray(payload?.prefixes);

  // At least one key or prefix must be present (§12.4).
  if (keys.length === 0 && prefixes.length === 0) {
    client.sendFrame(
      createErrorFrame(hub.idGen, frame.header.id, ERR_DATA_INVALID_SUBSCRIPTION, "data", "subscribe"),
    );
    return;
  }

  const session = hub.getSessionFor(client, frame.header.session!)!;
  session.subscribeData(client.id, keys, prefixes);

  client.sendFrame(subscriptionResponse(hub, frame, "subscribe"));
}

export function handleDataUnsubscribe(hub: StarfishServer, client: Client, frame: StarfishFrame): void {
  const payload = frame.payload as DataSubscribePayload | undefined;

  // Omitting both keys and prefixes clears all subscriptions. Idempotent (§12.4).
  const session = hub.getSessionFor(client, frame.header.session!)!;
  session.unsubscribeData(client.id, stringArray(payload?.keys), stringArray(payload?.prefixes));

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
      resource: "data",
      method,
      kind: "response",
      session: frame.header.session,
      replyTo: frame.header.id,
    },
    payload: { status: "ok" },
  };
}
