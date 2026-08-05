import type { StarfishFrame } from "./types.js";
import { uniqueId } from "./setup.js";

type SubscriptionOptions = { keys?: string[]; prefixes?: string[] };

function subscriptionFrame(
  session: string,
  method: "subscribe" | "unsubscribe",
  opts: SubscriptionOptions,
): StarfishFrame {
  return {
    header: {
      id: uniqueId(method === "subscribe" ? "ssub" : "sunsub"),
      resource: "state",
      method,
      kind: "request",
      session,
    },
    payload: { scope: "session", ...opts },
  };
}

export const stateSubscribeFrame = (session: string, opts: SubscriptionOptions = {}) =>
  subscriptionFrame(session, "subscribe", opts);

export const stateUnsubscribeFrame = (session: string, opts: SubscriptionOptions = {}) =>
  subscriptionFrame(session, "unsubscribe", opts);
