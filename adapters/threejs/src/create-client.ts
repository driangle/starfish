import { StarfishClient, type Unsubscribe } from "@driangle/starfish-client";
import type { StarfishThreeOptions } from "./types.js";
import { StarfishMedia } from "./media.js";
import { resolveRtcOptions } from "./rtc-options.js";

/**
 * Build the underlying {@link StarfishClient} and its optional media plane from
 * the adapter's options. Media is created only when `media` is set and RTC is
 * available, so `media` is `null` for data-only apps.
 */
export function createClient(options: StarfishThreeOptions): {
  client: StarfishClient;
  media: StarfishMedia | null;
} {
  const rtc = resolveRtcOptions(options.media);
  const client = new StarfishClient({
    server: options.url,
    project: options.project,
    client: { name: options.name, meta: options.meta },
    auth: options.auth,
    reconnect: options.reconnect,
    rtc,
  });
  const media = options.media && rtc ? new StarfishMedia({ client, media: options.media }) : null;
  return { client, media };
}

/**
 * Subscribe to the client's connection + presence streams and forward each
 * change to the adapter. Returns the unsubscribes to tear down on `stop()`.
 */
export function wireClientState(
  client: StarfishClient,
  handlers: {
    onConnected: (connected: boolean) => void;
    onPresence: (presence: Map<string, unknown>) => void;
  },
): Unsubscribe[] {
  return [
    client.connectionState$.subscribe((state) => handlers.onConnected(state === "connected")),
    client.presence$.subscribe((presence) => handlers.onPresence(presence)),
  ];
}
