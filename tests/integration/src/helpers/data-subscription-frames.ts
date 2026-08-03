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
      id: uniqueId(method === "subscribe" ? "dsub" : "dunsub"),
      resource: "data",
      method,
      kind: "request",
      session,
    },
    payload: { scope: "session", ...opts },
  };
}

export const dataSubscribeFrame = (session: string, opts: SubscriptionOptions = {}) =>
  subscriptionFrame(session, "subscribe", opts);

export const dataUnsubscribeFrame = (session: string, opts: SubscriptionOptions = {}) =>
  subscriptionFrame(session, "unsubscribe", opts);
